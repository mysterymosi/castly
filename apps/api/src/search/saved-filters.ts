import { schema } from "@workspace/db"
import {
  createSavedFilterInput,
  healthSchema,
  savedFilterIdInput,
  savedFilterListItemSchema,
  savedFilterSchema,
  talentFiltersSchema,
  updateSavedFilterInput,
  type TalentFilters,
} from "@workspace/schema"
import { and, asc, count, eq, ne, sql } from "drizzle-orm"

import { BookerError } from "../booker/errors.js"
import { ProjectError } from "../project/errors.js"
import { callProcedure } from "../trpc/errors.js"
import { bookerProcedure, router } from "../trpc/trpc.js"
import { resolveTalentPool, type Reader, type TalentPoolTransaction } from "./talent-pool.js"

/** Most filter sets one booker may keep. */
export const SAVED_FILTER_LIMIT = 50

const saved = schema.savedFilters
const fields = { id: saved.id, name: saved.name, filters: saved.filters }

function owned(bookerId: string, id: string) {
  return and(eq(saved.bookerId, bookerId), eq(saved.id, id))
}

/**
 * Checks criteria against today's definitions and the role's permissions, without running a
 * candidate query. A set outlives roles, so a role that is gone (deleted, or not this booker's)
 * just means no role: sensitive keys are then rejected, everything else saves.
 */
async function validate(db: Reader, bookerId: string, roleId: string | null, filters: TalentFilters) {
  try {
    await resolveTalentPool(db, bookerId, roleId, filters)
  } catch (error) {
    if (!(roleId && error instanceof ProjectError && error.code === "role_not_found")) throw error
    await resolveTalentPool(db, bookerId, null, filters)
  }
}

/**
 * Serialises a booker's writes (on their profile row) and checks the name is free, ignoring case.
 * The unique index is the backstop.
 */
async function lockAndCheckName(tx: TalentPoolTransaction, bookerId: string, name: string, exceptId?: string) {
  await tx.select({ id: schema.bookerProfiles.userId }).from(schema.bookerProfiles)
    .where(eq(schema.bookerProfiles.userId, bookerId)).for("update")
  const [taken] = await tx.select({ id: saved.id }).from(saved).where(and(
    eq(saved.bookerId, bookerId),
    sql`lower(${saved.name}) = lower(${name})`,
    exceptId ? ne(saved.id, exceptId) : undefined,
  )).limit(1)
  if (taken) throw new BookerError(`You already have a filter set called "${name}"`, "saved_filter_name_taken")
}

/**
 * The new filters, plus what the client couldn't edit: stored values of attributes unavailable
 * here, and the stored keyword query when the client doesn't manage keywords (`keepQuery`).
 */
function withKeptCriteria(filters: TalentFilters, stored: unknown, keep: readonly string[], keepQuery: boolean) {
  const previous = talentFiltersSchema.safeParse(stored)
  if (!previous.success) return filters
  const kept = Object.entries(previous.data.attributes ?? {})
    .filter(([key]) => keep.includes(key) && !Object.hasOwn(filters.attributes ?? {}, key))
  const query = keepQuery && filters.query === undefined ? previous.data.query : undefined
  const withQuery = query === undefined ? filters : { ...filters, query }
  if (kept.length === 0) return withQuery
  const merged = talentFiltersSchema.safeParse({
    ...withQuery, attributes: { ...filters.attributes, ...Object.fromEntries(kept) },
  })
  // Over the attribute limit once merged: keep the attributes the booker set here.
  return merged.success ? merged.data : withQuery
}

export const savedFiltersRouter = router({
  list: bookerProcedure.output(savedFilterListItemSchema.array()).query(async ({ ctx }) => {
    const rows = await ctx.db.select(fields).from(saved)
      .where(eq(saved.bookerId, ctx.userId)).orderBy(asc(saved.name), asc(saved.id))
    // Parsed per row: one set saved under an older filter schema mustn't hide all the others.
    return rows.map((row) => {
      const filters = talentFiltersSchema.safeParse(row.filters)
      return { ...row, filters: filters.success ? filters.data : null }
    })
  }),

  create: bookerProcedure.input(createSavedFilterInput).output(savedFilterSchema)
    .mutation(({ ctx, input }) => callProcedure(() => ctx.db.transaction(async (tx) => {
      const { roleId, name, filters } = input
      await validate(tx, ctx.userId, roleId, filters)
      await lockAndCheckName(tx, ctx.userId, name)
      const [{ total } = { total: 0 }] = await tx.select({ total: count() }).from(saved)
        .where(eq(saved.bookerId, ctx.userId))
      if (total >= SAVED_FILTER_LIMIT) {
        throw new BookerError(`You can keep up to ${SAVED_FILTER_LIMIT} filter sets. Delete one first.`, "saved_filter_limit")
      }
      const [row] = await tx.insert(saved).values({ bookerId: ctx.userId, name, filters }).returning(fields)
      return { ...row!, filters }
    }))),

  update: bookerProcedure.input(updateSavedFilterInput).output(savedFilterListItemSchema)
    .mutation(({ ctx, input }) => callProcedure(() => ctx.db.transaction(async (tx) => {
      const { id, roleId, name, keepAttributes = [], replacesQuery = false } = input
      if (name !== undefined) await lockAndCheckName(tx, ctx.userId, name, id)
      const [current] = await tx.select(fields).from(saved).where(owned(ctx.userId, id)).for("update")
      if (!current) throw new BookerError("Saved filter not found", "saved_filter_not_found")
      let filters: TalentFilters | undefined
      if (input.filters !== undefined) {
        // Only what the booker set here is checked against this role; kept values passed when saved.
        await validate(tx, ctx.userId, roleId, input.filters)
        filters = withKeptCriteria(input.filters, current.filters, keepAttributes, !replacesQuery)
      }
      const [row] = await tx.update(saved).set({ name, filters, updatedAt: sql`now()` })
        .where(owned(ctx.userId, id)).returning(fields)
      // A rename leaves outdated criteria as they are; they still list as not loadable.
      const parsed = talentFiltersSchema.safeParse(row!.filters)
      return { ...row!, filters: parsed.success ? parsed.data : null }
    }))),

  delete: bookerProcedure.input(savedFilterIdInput).output(healthSchema)
    .mutation(({ ctx, input }) => callProcedure(async () => {
      const [row] = await ctx.db.delete(saved).where(owned(ctx.userId, input.id)).returning({ id: saved.id })
      if (!row) throw new BookerError("Saved filter not found", "saved_filter_not_found")
      return { ok: true as const }
    })),
})
