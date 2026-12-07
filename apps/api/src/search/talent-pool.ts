import {
  allowsSensitiveFilters,
  checkAttributeFilters,
  type FilterAttributeTier,
  type ScoringContext,
  type ScoringRequirement,
} from "@workspace/core"
import type { Db } from "@workspace/db"
import { schema } from "@workspace/db"
import { searchQueryPrefixesLastWord, type RoleRequirement, type RoleRequirements, type TalentFilters } from "@workspace/schema"
import {
  and,
  arrayOverlaps,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  ne,
  not,
  or,
  sql,
  type SQL,
} from "drizzle-orm"
import { alias, type SelectedFields } from "drizzle-orm/pg-core"

import { BookerError } from "../booker/errors.js"
import { hasProfessionalApproval } from "../booker/verification.js"
import { loadVerticalCategoryWeights } from "../booker/vertical-weights.js"
import { DeckError } from "../deck/errors.js"
import { ProjectError } from "../project/errors.js"
import { requirementShapeError } from "../taxonomy/requirement-shape.js"

/** A swipe hides the talent from the same booker and role for this long (TECH_SPEC §7.2.2). */
const SWIPE_DECAY_DAYS = 30

/** The API pool or a transaction: stage 1 only reads. */
export type Reader = Pick<Db, "select">

type AttributeDefinition = typeof schema.attributeDefinitions.$inferSelect
type StandardAttribute = {
  key: string
  dataType: AttributeDefinition["dataType"]
  requirement: RoleRequirement
}

/** Server-resolved eligibility for a booker and optional role. */
type TalentPoolScope = {
  bookerId: string
  roleId: string | null
  projectId: string | null
  /** On a refill: the session whose queued talents (served or not) stage 1 must skip. */
  excludeQueuedIn?: string
  /** The booker's country (from their city); talents elsewhere are out of scope. */
  country: string | null
  /**
   * Professionally verified bookers can see `verified_bookers` rates, so a budget filter applies
   * to them. For anyone else those rates are treated like hidden ones: never filtered on, since
   * filtering would reveal the price.
   */
  bookerVerified: boolean
  /**
   * Category sets a talent must overlap, each expanded to its child categories: the role's
   * category, the booker's category filter, or — when neither names one — the vertical's
   * preferred categories. Empty means no category restriction.
   */
  categorySets: string[][]
  /** The filters in effect. In `resume` mode, any the current rules no longer allow are gone. */
  filters: TalentFilters
  standardAttributes: StandardAttribute[]
  /**
   * Stage 2's inputs other than the weights: the vertical's category weights, where the booker
   * is, and the role's requirements with their tiers. A briefed role's sensitive filters join
   * the requirements here as soft weights; they never reach SQL.
   */
  scoring: Omit<ScoringContext, "weights">
}

/** `ids` plus their direct children: a parent category stands for its subcategories. */
async function withChildCategories(db: Reader, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return []
  const children = await db
    .select({ id: schema.categories.id })
    .from(schema.categories)
    .where(inArray(schema.categories.parentId, ids))
  return [...new Set([...ids, ...children.map((row) => row.id)])]
}

async function activeDefinitions(db: Reader, keys: string[]) {
  if (keys.length === 0) return []
  return db
    .select({
      key: schema.attributeDefinitions.key,
      tier: schema.attributeDefinitions.tier,
      dataType: schema.attributeDefinitions.dataType,
      options: schema.attributeDefinitions.options,
    })
    .from(schema.attributeDefinitions)
    .where(
      and(
        inArray(schema.attributeDefinitions.key, keys),
        eq(schema.attributeDefinitions.active, true),
      ),
    )
}

/** Active slugs among `wanted`, for the taxonomy-backed attributes. */
async function activeTaxonomySlugs(db: Reader, key: "languages" | "accents", wanted: string[]) {
  const table = key === "languages" ? schema.languages : schema.accents
  const rows = await db.select({ slug: table.slug }).from(table)
    .where(and(eq(table.active, true), inArray(table.slug, wanted)))
  return new Set(rows.map((row) => row.slug))
}

/**
 * How filters that fail today's rules are handled.
 *
 * - `strict` (a new deck session, search, the admin inspector): reject the request.
 * - `resume` (an existing session's `deck.next`, refills and relaxation counts): the session was
 *   valid when it started, so drop what no longer passes and keep serving. A sensitive filter
 *   whose role lost its brief or active project is dropped, never applied, so the guard still
 *   holds.
 */
export type FilterMode = "strict" | "resume"

export async function loadOwnedRole(db: Reader, bookerId: string, roleId: string | null) {
  if (!roleId) return null
  const [role] = await db
    .select({
      projectId: schema.roles.projectId,
      categoryId: schema.roles.categoryId,
      brief: schema.roles.brief,
      requirements: schema.roles.requirements,
      projectStatus: schema.projects.status,
    })
    .from(schema.roles)
    .innerJoin(schema.projects, eq(schema.roles.projectId, schema.projects.id))
    .where(and(eq(schema.roles.id, roleId), eq(schema.projects.bookerId, bookerId)))
    .limit(1)
  if (!role) throw new ProjectError("Role not found", "role_not_found")
  return { ...role, requirements: role.requirements as RoleRequirements }
}

/**
 * Resolves the booker, role and filters into a stage 1 scope, and runs the sensitive-attribute
 * guard before anything reaches SQL. Throws `profile_required` without a booker profile and
 * `role_not_found` for a role that isn't the booker's.
 */
export async function resolveTalentPool(
  db: Reader,
  bookerId: string,
  roleId: string | null,
  filters: TalentFilters,
  mode: FilterMode = "strict",
): Promise<TalentPoolScope> {
  const [booker] = await db
    .select({
      vertical: schema.bookerProfiles.vertical,
      cityId: schema.bookerProfiles.cityId,
      region: schema.cities.region,
      country: schema.cities.country,
    })
    .from(schema.bookerProfiles)
    .leftJoin(schema.cities, eq(schema.bookerProfiles.cityId, schema.cities.id))
    .where(eq(schema.bookerProfiles.userId, bookerId))
    .limit(1)
  if (!booker) throw new BookerError("Finish your booker profile first", "profile_required")

  const role = await loadOwnedRole(db, bookerId, roleId)
  const briefed = allowsSensitiveFilters(role)

  const attributes = filters.attributes ?? {}
  let keys = Object.keys(attributes)
  const definitions = await activeDefinitions(db, [...new Set([...keys, ...Object.keys(role?.requirements ?? {})])])
  const byKey = new Map(definitions.map((definition) => [definition.key, definition]))
  const tiers: Record<string, FilterAttributeTier> = Object.fromEntries(
    definitions.flatMap(({ key, tier }) => tier === "prohibited" ? [] : [[key, tier] as const]),
  )
  let check = checkAttributeFilters(keys, tiers, role)
  // Resuming: drop what fails (retired keys first, then sensitive keys without a brief) and check
  // again. Each pass removes at least one key, so this ends.
  while (!check.ok && mode === "resume") {
    const failing = new Set(check.keys)
    keys = keys.filter((key) => !failing.has(key))
    check = checkAttributeFilters(keys, tiers, role)
  }
  if (!check.ok) {
    const list = check.keys.map((key) => `"${key}"`).join(", ")
    throw check.reason === "unknown_attribute"
      ? new DeckError(`Unknown attribute ${list}`, "unknown_attribute")
      : new DeckError(
          `${list} can only be used on an active role with a written brief`,
          "sensitive_requires_brief",
        )
  }

  const sensitiveAttributes: RoleRequirements = {}
  for (const key of check.sensitive) {
    const { dataType, options } = byKey.get(key)!
    const requirement = attributes[key]!
    const problem = requirementShapeError(key, dataType, requirement, options)
    if (problem) {
      if (mode === "resume") continue
      throw new DeckError(problem, "invalid_attribute_filter")
    }
    sensitiveAttributes[key] = requirement
  }

  const standardAttributes: StandardAttribute[] = []
  for (const key of check.standard) {
    const { dataType, options } = byKey.get(key)!
    let requirement = attributes[key]!
    let problem = requirementShapeError(key, dataType, requirement, options)
    // Languages and accents name taxonomy slugs, which the definition's options don't list.
    if (!problem && (key === "languages" || key === "accents") && "anyOf" in requirement) {
      const known = await activeTaxonomySlugs(db, key, requirement.anyOf)
      const unknown = requirement.anyOf.filter((slug) => !known.has(slug))
      if (unknown.length > 0) {
        if (mode === "resume" && known.size > 0) {
          requirement = { anyOf: requirement.anyOf.filter((slug) => known.has(slug)) }
        } else {
          problem = `"${key}" has no option ${unknown.join(", ")}`
        }
      }
    }
    if (problem) {
      if (mode === "resume") continue
      throw new DeckError(problem, "invalid_attribute_filter")
    }
    standardAttributes.push({ key, dataType, requirement })
  }
  const effectiveAttributes: RoleRequirements = {
    ...Object.fromEntries(standardAttributes.map(({ key, requirement }) => [key, requirement])),
    ...sensitiveAttributes,
  }
  const { attributes: _requested, ...otherFilters } = filters
  const effectiveFilters: TalentFilters = Object.keys(effectiveAttributes).length > 0
    ? { ...otherFilters, attributes: effectiveAttributes }
    : otherFilters

  const verticalWeights = await loadVerticalCategoryWeights(db, booker.vertical)
  const categorySets: string[][] = []
  if (role?.categoryId) categorySets.push(await withChildCategories(db, [role.categoryId]))
  if (filters.categoryIds) categorySets.push(await withChildCategories(db, filters.categoryIds))
  if (categorySets.length === 0) {
    const preferred = Object.keys(verticalWeights).filter((id) => verticalWeights[id]! > 0)
    if (preferred.length > 0) categorySets.push(await withChildCategories(db, preferred))
  }

  // The role's requirements, then its sensitive filters (which win on the same key). A
  // requirement whose definition has since been retired has no tier and drops out.
  const requirements: RoleRequirements = {
    ...role?.requirements,
    ...sensitiveAttributes,
  }
  const scoringRequirements: ScoringRequirement[] = Object.entries(requirements).flatMap(
    ([key, requirement]) => (Object.hasOwn(tiers, key) && (tiers[key] === "standard" || briefed)
      ? [{ key, tier: tiers[key]!, requirement, text: byKey.get(key)?.dataType === "text" }]
      : []),
  )

  return {
    bookerId,
    roleId,
    projectId: role?.projectId ?? null,
    country: booker.country,
    bookerVerified: await hasProfessionalApproval(db, bookerId),
    categorySets,
    filters: effectiveFilters,
    standardAttributes,
    scoring: {
      verticalWeights,
      booker: { cityId: booker.cityId, region: booker.region, country: booker.country },
      role: role
        ? { briefed, requirements: scoringRequirements }
        : null,
    },
  }
}

export type TalentPoolTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0]
type AuditSource = typeof schema.sensitiveFilterAudit.$inferInsert.source

/**
 * Logs one use of a briefed role's sensitive preferences. `resultCount` is the number of talent
 * the use matched in total, or `{ atLeast }` for a broad live count that stopped at its cap. It may be a function,
 * so a count only runs when there is something to audit.
 */
export async function auditSensitiveFilters(
  tx: TalentPoolTransaction,
  scope: TalentPoolScope,
  source: AuditSource,
  resultCount: number | (() => Promise<number>) | { atLeast: number },
  actorId?: string,
) {
  const { bookerId, roleId, projectId, scoring } = scope
  if (!roleId || !scoring.role?.briefed) return
  const sensitive = scoring.role.requirements.filter(({ tier }) => tier === "sensitive")
  if (sensitive.length === 0) return
  const attributes = Object.fromEntries(sensitive.map(({ key, requirement }) => [key, requirement]))
  const resultCountIsLowerBound = typeof resultCount === "object"
  const count = typeof resultCount === "function" ? await resultCount()
    : resultCountIsLowerBound ? resultCount.atLeast : resultCount
  await tx.insert(schema.sensitiveFilterAudit).values({
    bookerId, roleId, projectId, attributes, resultCount: count, resultCountIsLowerBound, source, actorId,
  })
}

const ts = schema.talentSearch

/** Great-circle distance between public city centres, in kilometres. */
function withinRadius(db: Reader, radius: NonNullable<TalentFilters["radius"]>) {
  const centre = alias(schema.cities, "radius_centre")
  const place = schema.cities
  const latitudeDelta = sql`radians(${place.latitude} - ${centre.latitude}) / 2`
  const longitudeDelta = sql`radians(${place.longitude} - ${centre.longitude}) / 2`
  const distance = sql`12742 * asin(sqrt(least(1.0,
    power(sin(${latitudeDelta}), 2) + cos(radians(${centre.latitude})) *
    cos(radians(${place.latitude})) * power(sin(${longitudeDelta}), 2)
  )))`
  return exists(db.select({ one: sql`1` }).from(place)
    .innerJoin(centre, eq(centre.id, radius.cityId))
    .where(and(
      eq(place.id, ts.cityId), eq(place.active, true), eq(centre.active, true),
      sql`${place.latitude} is not null and ${centre.latitude} is not null`,
      sql`${distance} <= ${radius.km}`,
    )))
}

function locationCondition(db: Reader, f: TalentFilters, willingToTravel: SQL) {
  const location = and(
    f.cityIds ? inArray(ts.cityId, f.cityIds) : undefined,
    f.regions ? inArray(ts.region, f.regions) : undefined,
    f.radius ? withinRadius(db, f.radius) : undefined,
  )
  if (!f.willingToTravel) return location
  return location ? or(location, willingToTravel) : willingToTravel
}

function hasVerifiedId(db: Reader) {
  const v = schema.verifications
  return exists(db.select({ one: sql`1` }).from(v).where(and(
    eq(v.userId, ts.talentId),
    eq(v.tier, "id"),
    eq(v.status, "approved"),
    or(isNull(v.expiresAt), gt(v.expiresAt, sql`now()`)),
  )))
}

function matchesStandardAttribute(db: Reader, { key, dataType, requirement }: StandardAttribute) {
  if ("anyOf" in requirement) {
    if (key === "languages" || key === "accents") {
      const [table, ids] = key === "languages" ? [schema.languages, ts.languageIds] : [schema.accents, ts.accentIds]
      const selected = db.select({ id: table.id }).from(table)
        .where(and(eq(table.active, true), inArray(table.slug, requirement.anyOf)))
      return sql`${ids} && ARRAY(${selected})`
    }
    if (dataType === "text") {
      // Same rule as `textAttributeMatches` in scoring: the typed text appears anywhere in the
      // value, ignoring case. Free-text fields are often lists ("ARRI Alexa Mini, Sony FX6").
      const needles = requirement.anyOf.map((choice) => choice.trim()).filter(Boolean)
      if (needles.length === 0) return sql`false`
      return or(...needles.map((needle) =>
        sql`strpos(lower(${ts.attrs} ->> ${key}::text), lower(${needle}::text)) > 0`))
    }
    return or(...requirement.anyOf.map((choice) => {
      const value = dataType === "multi_select" ? [choice] : choice
      return sql`${ts.attrs} @> ${JSON.stringify({ [key]: value })}::jsonb`
    }))
  }
  if ("equals" in requirement) {
    return sql`${ts.attrs} @> ${JSON.stringify({ [key]: requirement.equals })}::jsonb`
  }
  const value = sql`${ts.attrs} -> ${key}::text`
  return and(
    sql`jsonb_typeof(${value}) = 'number'`,
    requirement.min !== undefined ? sql`${value} >= to_jsonb(${requirement.min}::numeric)` : undefined,
    requirement.max !== undefined ? sql`${value} <= to_jsonb(${requirement.max}::numeric)` : undefined,
  )
}

/** A day rate that this booker cannot use for budget comparisons. */
export function isRateOnRequest(bookerVerified: boolean) {
  return sql<boolean>`${or(
    isNull(ts.rateDayMin),
    eq(ts.rateVisibility, "hidden"),
    bookerVerified ? undefined : eq(ts.rateVisibility, "verified_bookers"),
  )}`
}

/**
 * A keyword query as a tsquery. `websearch_to_tsquery` reads it like a search box (quoted phrases,
 * `-word` to exclude, `or`), and `search_unaccent` folds accents the way `search_tsv` was built. A
 * last word still being typed also matches as a prefix, so "Lufo" finds "Lufodo" in the live
 * count and the results alike: the last lexeme of the parsed query gains `:*`.
 */
function keywordQuery(query: string) {
  const parsed = sql`websearch_to_tsquery('simple', public.search_unaccent(${query}))`
  if (!searchQueryPrefixesLastWord(query)) return parsed
  return sql`to_tsquery('simple', regexp_replace(${parsed}::text, ${"'((?:[^']|'')*)'$"}, ${"'\\1':*"}))`
}

/** Eligibility rules for both deck and explicit search. */
function talentPoolConditions(db: Reader, scope: TalentPoolScope) {
  const swipes = schema.swipes
  const blocks = schema.blocks
  const f = scope.filters

  const recentSwipe = db
    .select({ one: sql`1` })
    .from(swipes)
    .where(
      and(
        eq(swipes.bookerId, scope.bookerId),
        scope.roleId ? eq(swipes.roleId, scope.roleId) : isNull(swipes.roleId),
        eq(swipes.talentId, ts.talentId),
        isNull(swipes.undoneAt),
        gt(swipes.createdAt, sql`now() - make_interval(days => ${SWIPE_DECAY_DAYS})`),
      ),
    )
  // Two anti-joins rather than one OR, so each direction is an index lookup.
  const blockedByBooker = db
    .select({ one: sql`1` })
    .from(blocks)
    .where(and(eq(blocks.blockerId, scope.bookerId), eq(blocks.blockedId, ts.talentId)))
  const blockedBooker = db
    .select({ one: sql`1` })
    .from(blocks)
    .where(and(eq(blocks.blockerId, ts.talentId), eq(blocks.blockedId, scope.bookerId)))

  const conditions: (SQL | undefined)[] = [
    eq(ts.status, "live"),
    ne(ts.talentId, scope.bookerId),
    f.query ? sql`${ts.searchTsv} @@ ${keywordQuery(f.query)}` : undefined,
    scope.country ? eq(ts.country, scope.country) : undefined,
    ...scope.categorySets.map((ids) => arrayOverlaps(ts.categoryIds, ids)),
    // With a location, "willing to travel" widens it: local talent, or anyone in scope who will
    // travel in. Without one it narrows the pool to talent who travel.
    locationCondition(db, f, eq(ts.willingToTravel, true)),
    f.availabilityMonths ? not(arrayOverlaps(ts.bookedMonths, f.availabilityMonths)) : undefined,
    f.idVerified ? hasVerifiedId(db) : undefined,
    f.skillIds ? arrayOverlaps(ts.skillIds, f.skillIds) : undefined,
    f.languageIds ? arrayOverlaps(ts.languageIds, f.languageIds) : undefined,
    f.accentIds ? arrayOverlaps(ts.accentIds, f.accentIds) : undefined,
    // A budget never drops a talent whose rate this booker can't see (PRD §7.3): hidden or unset
    // rates, and verified-only rates for an unverified booker. Excluding those would reveal the
    // price. They stay in the pool as "on request".
    f.rateDayMin !== undefined || f.rateDayMax !== undefined
      ? or(
          isRateOnRequest(scope.bookerVerified),
          // The talent's quoted range overlaps the budget: their top rate reaches the minimum
          // (a single quoted rate counts as both ends), and their lowest rate fits the maximum.
          and(
            f.rateDayMin !== undefined
              ? sql`coalesce(${ts.rateDayMax}, ${ts.rateDayMin}) >= ${String(f.rateDayMin)}`
              : undefined,
            f.rateDayMax !== undefined ? lte(ts.rateDayMin, String(f.rateDayMax)) : undefined,
          ),
        )
      : undefined,
    f.hasShowreel ? eq(ts.hasShowreel, true) : undefined,
    f.minCredits !== undefined ? gte(ts.creditCount, f.minCredits) : undefined,
    ...scope.standardAttributes.map((attribute) => {
      const definitions = schema.attributeDefinitions
      // Recheck the tier in the same snapshot as the projection read, in case ops changed it
      // between scope resolution and query execution.
      const current = db.select({ one: sql`1` }).from(definitions).where(and(
        eq(definitions.key, attribute.key),
        eq(definitions.tier, "standard"),
        eq(definitions.active, true),
        eq(definitions.dataType, attribute.dataType),
      ))
      return and(exists(current), matchesStandardAttribute(db, attribute))
    }),
    not(exists(recentSwipe)),
    not(exists(blockedByBooker)),
    not(exists(blockedBooker)),
    scope.excludeQueuedIn
      ? not(
          exists(
            db
              .select({ one: sql`1` })
              .from(schema.deckQueue)
              .where(
                and(
                  eq(schema.deckQueue.sessionId, scope.excludeQueuedIn),
                  eq(schema.deckQueue.talentId, ts.talentId),
                ),
              ),
          ),
        )
      : undefined,
  ]
  return and(...conditions)
}

/**
 * Choose columns, ordering and pagination at the call site. Eligibility always comes from here;
 * `extra` narrows it further (a page cursor), never widens it.
 */
export function talentPoolQuery<T extends SelectedFields>(
  db: Reader,
  scope: TalentPoolScope,
  selection: T,
  extra?: SQL,
) {
  return db.select(selection).from(ts).where(and(talentPoolConditions(db, scope), extra))
}

export async function countTalentPool(db: Reader, scope: TalentPoolScope) {
  const [row] = await talentPoolQuery(db, scope, { count: sql<number>`count(*)::int` })
  return row?.count ?? 0
}

