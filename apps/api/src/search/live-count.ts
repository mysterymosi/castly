import { TRPCError } from "@trpc/server"
import type { Db } from "@workspace/db"
import { BROAD_SEARCH_COUNT_MIN, broadSearchCount, type TalentFilters } from "@workspace/schema"
import { sql } from "drizzle-orm"

import { auditSensitiveFilters, resolveTalentPool, talentPoolQuery, type TalentPoolTransaction } from "./talent-pool.js"

/**
 * Time the whole count may take on the server, leaving room in the 300 ms p95 target for the
 * network and tRPC. Postgres only limits single statements, so the count statement gets what is
 * left after resolving the scope.
 */
export const LIVE_COUNT_BUDGET_MS = 250

function timedOut(cause?: unknown) {
  return new TRPCError({ code: "TIMEOUT", message: "The live count timed out. Retry or apply your filters.", cause })
}

function isStatementTimeout(error: unknown) {
  const cause = error instanceof Error ? error.cause ?? error : error
  return typeof cause === "object" && cause !== null && "code" in cause && cause.code === "57014"
}

/**
 * `search.count` for the filter panel. Counts at most `BROAD_SEARCH_COUNT_MIN` matches: a pool
 * that reaches it shows as "1,000+", anything smaller is exact. The label therefore never goes up
 * when filters narrow, never rests on a planner guess, and the count's cost stops at the cap
 * however many talents match.
 */
export async function liveSearchCount(db: Db, bookerId: string, roleId: string | null, filters: TalentFilters) {
  const deadline = performance.now() + LIVE_COUNT_BUDGET_MS
  const limitStatements = (tx: TalentPoolTransaction, ms: number) =>
    // `set local`: only this transaction gets the interactive timeout, even on a reused connection.
    tx.execute(sql`select set_config('statement_timeout', ${`${Math.max(1, Math.floor(ms))}ms`}, true)`)
  try {
    return await db.transaction(async (tx) => {
      await limitStatements(tx, LIVE_COUNT_BUDGET_MS)
      const scope = await resolveTalentPool(tx, bookerId, roleId, filters)

      const remaining = deadline - performance.now()
      if (remaining <= 0) throw timedOut()
      await limitStatements(tx, remaining)
      const capped = talentPoolQuery(tx, scope, { one: sql`1` }).limit(BROAD_SEARCH_COUNT_MIN)
      const [row] = await tx.execute<{ n: number }>(sql`select count(*)::int as n from (${capped}) capped`)
      const count = row?.n ?? 0
      const broad = count >= BROAD_SEARCH_COUNT_MIN

      await auditSensitiveFilters(tx, scope, "search.count", broad ? { atLeast: count } : count)
      return { count: broad ? broadSearchCount : count } as const
    })
  } catch (error) {
    if (isStatementTimeout(error)) throw timedOut(error)
    throw error
  }
}
