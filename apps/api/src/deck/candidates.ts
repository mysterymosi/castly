import type { AttributeValue, DeckCandidate } from "@workspace/core"
import { schema } from "@workspace/db"
import type { TalentFilters } from "@workspace/schema"
import { and, desc, eq, inArray, sql } from "drizzle-orm"

import {
  countTalentPool,
  resolveTalentPool,
  talentPoolQuery,
  type FilterMode,
  type Reader,
} from "../search/talent-pool.js"
import { candidateExposure, managingAgencies } from "./exposure.js"

export type { Reader } from "../search/talent-pool.js"

/** Stage 1's cap (TECH_SPEC §7.1): enough for a session plus refills, small enough for one query. */
export const CANDIDATE_LIMIT = 500

export type CandidateScope = Awaited<ReturnType<typeof resolveTalentPool>> & { seed: number }

export async function resolveCandidateScope(
  db: Reader,
  bookerId: string,
  roleId: string | null,
  filters: TalentFilters,
  seed: number,
  mode: FilterMode = "strict",
): Promise<CandidateScope> {
  return { ...(await resolveTalentPool(db, bookerId, roleId, filters, mode)), seed }
}

/**
 * Stage 1 (TECH_SPEC §7.1) as one query over `talent_search`: the hard filters, best quality
 * first, ties broken by a session-seeded hash so two bookers in one vertical get different decks.
 * On a role, talent who raised a hand for it come before that, so the limit never drops one who
 * passed the filters (PRD §7.4); how high they land is still scoring's call.
 * Returned unawaited so the measurement script can `EXPLAIN ANALYZE` the exact query.
 */
export function candidateQuery(db: Reader, scope: CandidateScope) {
  const ts = schema.talentSearch
  const hands = schema.raisedHands
  const raisedHand = scope.roleId
    ? inArray(ts.talentId, db.select({ id: hands.talentId }).from(hands).where(eq(hands.roleId, scope.roleId)))
    : null
  return talentPoolQuery(db, scope, {
    talentId: ts.talentId,
    categoryIds: ts.categoryIds,
    cityId: ts.cityId,
    region: ts.region,
    country: ts.country,
    qualityScore: ts.qualityScore,
    freshnessScore: ts.freshnessScore,
    responsivenessScore: ts.responsivenessScore,
    languageIds: ts.languageIds,
    accentIds: ts.accentIds,
    attrs: ts.attrs,
    raisedHand: sql<boolean>`${raisedHand ?? sql`false`}`,
  })
    .orderBy(
      ...(raisedHand ? [desc(raisedHand)] : []),
      desc(ts.qualityScore),
      sql`md5(${ts.talentId}::text || ${String(scope.seed)})`,
    )
    .limit(CANDIDATE_LIMIT)
}

/** How many talents stage 1 would return for `scope`, uncapped. Exhaustion suggestions rank by it. */
export function countCandidates(db: Reader, scope: CandidateScope) {
  return countTalentPool(db, scope)
}

/** Slug by id for a taxonomy-backed attribute, which role requirements name by slug. */
async function taxonomySlugs(db: Reader, key: "languages" | "accents") {
  const table = key === "languages" ? schema.languages : schema.accents
  const rows = await db.select({ id: table.id, slug: table.slug }).from(table)
  return new Map(rows.map((row) => [row.id, row.slug]))
}

const WITHHELD = "prefer_not_to_say"

/** A stored sensitive value as scoring reads it, or null when withheld or empty (neutral). */
function sensitiveValue(row: { dataType: string; text: string | null; number: string | null; bool: boolean | null }) {
  if (row.text !== null) {
    if (row.dataType !== "multi_select") return row.text === WITHHELD ? null : row.text
    const picked = row.text.split(",").filter((choice) => choice !== WITHHELD)
    return picked.length > 0 ? picked : null
  }
  return row.number !== null ? Number(row.number) : row.bool
}

/** Read only opted-in values for the keys a briefed role actually asks about. */
async function sensitiveValues(db: Reader, scope: CandidateScope, ids: string[]) {
  const values = new Map<string, Record<string, AttributeValue>>()
  const role = scope.scoring.role
  if (!role?.briefed || ids.length === 0) return values
  const keys = role.requirements.filter(({ tier }) => tier === "sensitive").map(({ key }) => key)
  if (keys.length === 0) return values

  const a = schema.talentAttributes
  const d = schema.attributeDefinitions
  const rows = await db.select({
    talentId: a.talentId, key: d.key, dataType: d.dataType,
    text: a.valueText, number: a.valueNum, bool: a.valueBool,
  }).from(a).innerJoin(d, eq(d.id, a.definitionId)).where(and(
    inArray(a.talentId, ids), inArray(d.key, keys), eq(d.tier, "sensitive"), eq(d.active, true), eq(a.isVisible, true),
  ))
  for (const row of rows) {
    const value = sensitiveValue(row)
    if (value === null) continue
    const attributes = values.get(row.talentId) ?? {}
    attributes[row.key] = value
    values.set(row.talentId, attributes)
  }
  return values
}

/**
 * Runs stage 1 and shapes each row for stages 2 and 3. Attributes are what role matching reads,
 * and only the ones the role asks about: languages and accents from the projection's id lists,
 * and other standard attributes from its `attrs`. Stage 1 handles the standard attribute filters.
 * Exposure and managing agency come from two batched reads over the candidates.
 */
export async function generateCandidates(db: Reader, scope: CandidateScope): Promise<DeckCandidate[]> {
  const rows = await candidateQuery(db, scope)
  const ids = rows.map((row) => row.talentId)
  const exposure = await candidateExposure(db, ids)
  const agencies = await managingAgencies(db, ids)
  const sensitive = await sensitiveValues(db, scope, ids)
  const asked = new Set((scope.scoring.role?.requirements ?? []).flatMap(({ tier, key }) =>
    tier === "standard" ? [key] : []))
  const slugs = {
    languages: asked.has("languages") ? await taxonomySlugs(db, "languages") : null,
    accents: asked.has("accents") ? await taxonomySlugs(db, "accents") : null,
  }
  return rows.map(({ languageIds, accentIds, attrs, ...row }) => {
    const attributes = sensitive.get(row.talentId) ?? {}
    const projected = (attrs ?? {}) as Record<string, AttributeValue>
    for (const key of asked) {
      if (key !== "languages" && key !== "accents" && Object.hasOwn(projected, key)) {
        attributes[key] = projected[key]!
      }
    }
    for (const [key, ids] of [
      ["languages", languageIds],
      ["accents", accentIds],
    ] as const) {
      const map = slugs[key]
      if (map && ids.length > 0) {
        attributes[key] = ids.flatMap((id) => map.get(id) ?? [])
      }
    }
    return {
      ...row,
      qualityScore: Number(row.qualityScore),
      freshnessScore: Number(row.freshnessScore),
      responsivenessScore: Number(row.responsivenessScore),
      attributes,
      agencyId: agencies.get(row.talentId) ?? null,
      impressions7d: exposure.get(row.talentId)?.impressions7d ?? 0,
      lifetimeImpressions: exposure.get(row.talentId)?.lifetime ?? 0,
      // Boosts (M10) feed this; until then it never adds to a score.
      boost: 0,
    }
  })
}
