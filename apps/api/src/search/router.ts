import { allowsSensitiveFilters } from "@workspace/core"
import { schema } from "@workspace/db"
import {
  searchCountInput,
  searchCountSchema,
  searchCursor,
  searchFilterOptionsInput,
  searchFilterOptionsSchema,
  searchQueryInput,
  searchQuerySchema,
} from "@workspace/schema"
import { and, asc, desc, eq, gt, inArray, isNotNull, lt, or, sql } from "drizzle-orm"

import { ProjectError } from "../project/errors.js"
import { callProcedure } from "../trpc/errors.js"
import { bookerProcedure, router } from "../trpc/trpc.js"
import { savedFiltersRouter } from "./saved-filters.js"
import { auditSensitiveFilters, countTalentPool, isRateOnRequest, loadOwnedRole, resolveTalentPool, talentPoolQuery } from "./talent-pool.js"

const ts = schema.talentSearch
const { categories, cities, skills, languages, accents, attributeDefinitions: defs } = schema

export const searchRouter = router({
  savedFilters: savedFiltersRouter,
  filterOptions: bookerProcedure.input(searchFilterOptionsInput).output(searchFilterOptionsSchema)
    .query(({ ctx: { db, userId }, input }) => callProcedure(async () => {
    // Options are a catalog, not an access check: a deleted or foreign role just means standard
    // options only, so the panel still works. search.count and search.query still reject it.
    const role = await loadOwnedRole(db, userId, input.roleId).catch((error: unknown) => {
      if (error instanceof ProjectError && error.code === "role_not_found") return null
      throw error
    })
    const sensitiveAllowed = allowsSensitiveFilters(role)
    const tiers = sensitiveAllowed ? ["standard", "sensitive"] as const : ["standard"] as const
    const [categoryOptions, cityOptions, skillOptions, languageOptions, accentOptions, attributes] = await Promise.all([
      db.select({ id: categories.id, name: categories.name, kind: categories.kind }).from(categories)
        .where(eq(categories.active, true)).orderBy(asc(categories.sort), asc(categories.name)),
      db.select({ id: cities.id, name: cities.name, supportsRadius: sql<boolean>`${isNotNull(cities.latitude)}` })
        .from(cities).where(eq(cities.active, true)).orderBy(asc(cities.name)),
      db.select({ id: skills.id, name: skills.name }).from(skills).where(eq(skills.active, true)).orderBy(asc(skills.name)),
      db.select({ id: languages.id, name: languages.name }).from(languages).where(eq(languages.active, true)).orderBy(asc(languages.name)),
      db.select({ id: accents.id, name: accents.name }).from(accents).where(eq(accents.active, true)).orderBy(asc(accents.name)),
      db.select({
        key: defs.key, label: defs.label, tier: defs.tier, dataType: defs.dataType, options: defs.options,
        appliesToCategoryIds: defs.appliesToCategoryIds,
      })
        .from(defs).where(and(eq(defs.active, true), inArray(defs.tier, tiers))).orderBy(asc(defs.label)),
    ])
    return { categories: categoryOptions, cities: cityOptions, skills: skillOptions,
      languages: languageOptions, accents: accentOptions, sensitiveAllowed,
      attributes: attributes.flatMap(({ tier, ...attribute }) => tier === "prohibited" ? [] : [{ ...attribute, tier }]) }
  })),
  query: bookerProcedure
    .input(searchQueryInput)
    .output(searchQuerySchema)
    .query(({ ctx, input }) => callProcedure(() => ctx.db.transaction(async (tx) => {
      const scope = await resolveTalentPool(tx, ctx.userId, input.roleId, input.filters)
      const { cursor } = input
      // Sorted by quality descending, then id ascending; the cursor is the last row returned.
      const after = cursor
        ? or(
            lt(ts.qualityScore, cursor.qualityScore),
            and(eq(ts.qualityScore, cursor.qualityScore), gt(ts.talentId, cursor.talentId)),
          )
        : undefined
      const rows = await talentPoolQuery(tx, scope, {
        talentId: ts.talentId,
        qualityScore: ts.qualityScore,
        rateOnRequest: isRateOnRequest(scope.bookerVerified),
      }, after)
        .orderBy(desc(ts.qualityScore), asc(ts.talentId))
        .limit(input.limit + 1)
      const page = rows.slice(0, input.limit)
      const last = page.at(-1)
      // One audit row per search, on its first page, with the total match count. Later pages use
      // the same filters and would only repeat it.
      if (!cursor) await auditSensitiveFilters(tx, scope, "search.query", () => countTalentPool(tx, scope))
      return {
        results: page.map(({ talentId, rateOnRequest }) => ({ talentId, rateOnRequest })),
        nextCursor: rows.length > input.limit && last ? searchCursor(last) : null,
      }
    }))),

  count: bookerProcedure
    .input(searchCountInput)
    .output(searchCountSchema)
    .query(({ ctx, input }) => callProcedure(() => ctx.db.transaction(async (tx) => {
      const scope = await resolveTalentPool(tx, ctx.userId, input.roleId, input.filters)
      const count = await countTalentPool(tx, scope)
      await auditSensitiveFilters(tx, scope, "search.count", count)
      return { count }
    }))),
})
