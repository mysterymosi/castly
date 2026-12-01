import { schema } from "@workspace/db"
import {
  searchCountInput,
  searchCountSchema,
  searchCursor,
  searchFilterOptionsSchema,
  searchQueryInput,
  searchQuerySchema,
} from "@workspace/schema"
import { and, asc, desc, eq, gt, isNotNull, lt, or, sql } from "drizzle-orm"

import { callProcedure } from "../trpc/errors.js"
import { bookerProcedure, router } from "../trpc/trpc.js"
import { countTalentPool, isRateOnRequest, resolveTalentPool, talentPoolQuery } from "./talent-pool.js"

const ts = schema.talentSearch
const { categories, cities, skills, languages, accents, attributeDefinitions: defs } = schema

export const searchRouter = router({
  filterOptions: bookerProcedure.output(searchFilterOptionsSchema).query(async ({ ctx: { db } }) => {
    const [categoryOptions, cityOptions, skillOptions, languageOptions, accentOptions, attributes] = await Promise.all([
      db.select({ id: categories.id, name: categories.name, kind: categories.kind }).from(categories)
        .where(eq(categories.active, true)).orderBy(asc(categories.sort), asc(categories.name)),
      db.select({ id: cities.id, name: cities.name, supportsRadius: sql<boolean>`${isNotNull(cities.latitude)}` })
        .from(cities).where(eq(cities.active, true)).orderBy(asc(cities.name)),
      db.select({ id: skills.id, name: skills.name }).from(skills).where(eq(skills.active, true)).orderBy(asc(skills.name)),
      db.select({ id: languages.id, name: languages.name }).from(languages).where(eq(languages.active, true)).orderBy(asc(languages.name)),
      db.select({ id: accents.id, name: accents.name }).from(accents).where(eq(accents.active, true)).orderBy(asc(accents.name)),
      db.select({
        key: defs.key, label: defs.label, dataType: defs.dataType, options: defs.options,
        appliesToCategoryIds: defs.appliesToCategoryIds,
      })
        .from(defs).where(and(eq(defs.active, true), eq(defs.tier, "standard"))).orderBy(asc(defs.label)),
    ])
    return { categories: categoryOptions, cities: cityOptions, skills: skillOptions,
      languages: languageOptions, accents: accentOptions, attributes }
  }),
  query: bookerProcedure
    .input(searchQueryInput)
    .output(searchQuerySchema)
    .query(({ ctx, input }) => callProcedure(async () => {
      const scope = await resolveTalentPool(ctx.db, ctx.userId, input.roleId, input.filters)
      const { cursor } = input
      // Sorted by quality descending, then id ascending; the cursor is the last row returned.
      const after = cursor
        ? or(
            lt(ts.qualityScore, cursor.qualityScore),
            and(eq(ts.qualityScore, cursor.qualityScore), gt(ts.talentId, cursor.talentId)),
          )
        : undefined
      const rows = await talentPoolQuery(ctx.db, scope, {
        talentId: ts.talentId,
        qualityScore: ts.qualityScore,
        rateOnRequest: isRateOnRequest(scope.bookerVerified),
      }, after)
        .orderBy(desc(ts.qualityScore), asc(ts.talentId))
        .limit(input.limit + 1)
      const page = rows.slice(0, input.limit)
      const last = page.at(-1)
      return {
        results: page.map(({ talentId, rateOnRequest }) => ({ talentId, rateOnRequest })),
        nextCursor: rows.length > input.limit && last ? searchCursor(last) : null,
      }
    })),

  count: bookerProcedure
    .input(searchCountInput)
    .output(searchCountSchema)
    .query(({ ctx, input }) => callProcedure(async () => {
      const scope = await resolveTalentPool(ctx.db, ctx.userId, input.roleId, input.filters)
      return { count: await countTalentPool(ctx.db, scope) }
    })),
})
