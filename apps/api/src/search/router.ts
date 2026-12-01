import { schema } from "@workspace/db"
import {
  searchCountInput,
  searchCountSchema,
  searchCursor,
  searchQueryInput,
  searchQuerySchema,
} from "@workspace/schema"
import { and, asc, desc, eq, gt, lt, or } from "drizzle-orm"

import { callProcedure } from "../trpc/errors.js"
import { bookerProcedure, router } from "../trpc/trpc.js"
import { countTalentPool, resolveTalentPool, talentPoolQuery } from "./talent-pool.js"

const ts = schema.talentSearch

export const searchRouter = router({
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
      const rows = await talentPoolQuery(ctx.db, scope, { talentId: ts.talentId, qualityScore: ts.qualityScore }, after)
        .orderBy(desc(ts.qualityScore), asc(ts.talentId))
        .limit(input.limit + 1)
      const page = rows.slice(0, input.limit)
      const last = page.at(-1)
      return {
        talentIds: page.map((row) => row.talentId),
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
