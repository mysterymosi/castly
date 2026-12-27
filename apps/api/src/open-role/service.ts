import { RAISE_WEEKLY_CAP_KEY, raiseWeeklyCapFromRows } from "@workspace/core"
import { schema, type Db } from "@workspace/db"
import type { browseOpenRolesInput, OpenRoleList, RaiseAllowance, removeOpenRoleInput, WhosHiring } from "@workspace/schema"
import { and, asc, desc, eq, exists, gt, inArray, isNull, lt, ne, not, or, sql, type SQLWrapper } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import type { z } from "zod"

import { AdminError } from "../admin/errors.js"
import { activeProfessionalApproval } from "../booker/verification.js"
import { OpenRoleError } from "./errors.js"

const {
  blocks,
  bookerProfiles,
  categories,
  cities,
  deckSessions,
  projects,
  pushNotifications,
  raisedHands,
  rankingWeights,
  roles,
  talentCategories,
  talentProfiles,
  users,
  verifications,
} = schema

type Reader = Pick<Db, "select">

const RAISE_WINDOW_DAYS = 7
const HIRING_WINDOW_DAYS = 7
const DAY_MS = 86_400_000

/** The talent's city and categories. Both may be empty: talent mode comes before a profile. */
async function talentScope(db: Reader, talentId: string) {
  const [[profile], own] = await Promise.all([
    db
      .select({ cityId: cities.id, cityName: cities.name })
      .from(talentProfiles)
      .innerJoin(cities, eq(cities.id, talentProfiles.cityId))
      .where(eq(talentProfiles.userId, talentId)),
    db
      .select({ id: categories.id, parentId: categories.parentId, name: categories.name })
      .from(talentCategories)
      .innerJoin(categories, eq(categories.id, talentCategories.categoryId))
      .where(eq(talentCategories.talentId, talentId))
      .orderBy(desc(talentCategories.isPrimary), asc(talentCategories.sort)),
  ])
  return {
    city: profile ?? null,
    categoryNames: own.map((c) => c.name),
    // A role's deck takes in its category's subcategories, so talent in one sees the parent's roles.
    categoryIds: [...new Set(own.flatMap((c) => (c.parentId ? [c.id, c.parentId] : [c.id])))],
  }
}

/**
 * Which roles this talent's board can hold, for a query on `roles` joined to `projects` and
 * `users` (the booker). Leaves out a suspended booker's roles, the talent's own (one account can
 * be both talent and booker), any across a block in either direction, and finished shoots.
 * `talentId` is one talent, or a column when asking about many.
 */
function onBoardFor(db: Reader, talentId: string | SQLWrapper) {
  const blocked = db
    .select({ id: blocks.blockerId })
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, talentId), eq(blocks.blockedId, projects.bookerId)),
        and(eq(blocks.blockerId, projects.bookerId), eq(blocks.blockedId, talentId)),
      ),
    )
  const lastDay = sql`coalesce(${roles.shootEndsOn}, ${roles.shootStartsOn})`
  return and(
    eq(roles.isPublished, true),
    eq(users.status, "active"),
    ne(projects.bookerId, talentId),
    not(exists(blocked)),
    sql`(${lastDay} is null or ${lastDay} >= (now() at time zone 'Africa/Lagos')::date)`,
  )
}

/** The cap is read fresh, not cached: ops lower it to stop spam, which can't wait. */
async function raiseAllowance(db: Reader, talentId: string): Promise<RaiseAllowance> {
  const rows = await db
    .select({ key: rankingWeights.key, value: rankingWeights.value })
    .from(rankingWeights)
    .where(eq(rankingWeights.key, RAISE_WEEKLY_CAP_KEY))
  const cap = raiseWeeklyCapFromRows(rows.map((row) => ({ key: row.key, value: Number(row.value) })))
  const recent = await db
    .select({ createdAt: raisedHands.createdAt })
    .from(raisedHands)
    .where(
      and(
        eq(raisedHands.talentId, talentId),
        gt(raisedHands.createdAt, sql`now() - make_interval(days => ${RAISE_WINDOW_DAYS})`),
      ),
    )
    .orderBy(desc(raisedHands.createdAt))
    .limit(cap)
  // Newest first, so with the cap used up the last row is the one whose expiry frees a raise,
  // even when ops have since lowered the cap.
  const blocking = recent.length === cap ? recent.at(-1) : undefined
  return {
    cap,
    left: cap - recent.length,
    nextAt: blocking ? new Date(blocking.createdAt.getTime() + RAISE_WINDOW_DAYS * DAY_MS).toISOString() : null,
  }
}

/**
 * Published roles, newest first, in the talent's own categories and city unless they widen either.
 * The inner joins also leave out roles whose category or city was deleted.
 */
export async function browseOpenRoles(
  db: Db,
  talentId: string,
  input: z.output<typeof browseOpenRolesInput>,
): Promise<OpenRoleList> {
  const [scope, raises] = await Promise.all([talentScope(db, talentId), raiseAllowance(db, talentId)])
  const { cursor } = input
  const after = cursor ? new Date(cursor.publishedAt) : null
  const rows = await db
    .select({
      id: roles.id,
      name: roles.name,
      brief: roles.brief,
      categoryId: categories.id,
      categoryName: categories.name,
      cityId: cities.id,
      cityName: cities.name,
      shootStartsOn: roles.shootStartsOn,
      shootEndsOn: roles.shootEndsOn,
      rateMin: roles.rateMin,
      rateMax: roles.rateMax,
      rateCurrency: roles.rateCurrency,
      publishedAt: roles.publishedAt,
      bookerVerified: exists(
        db
          .select({ id: verifications.id })
          .from(verifications)
          .where(activeProfessionalApproval(projects.bookerId)),
      ).mapWith(Boolean),
      raised: exists(
        db
          .select({ roleId: raisedHands.roleId })
          .from(raisedHands)
          .where(and(eq(raisedHands.talentId, talentId), eq(raisedHands.roleId, roles.id))),
      ).mapWith(Boolean),
    })
    .from(roles)
    .innerJoin(projects, eq(projects.id, roles.projectId))
    .innerJoin(users, eq(users.id, projects.bookerId))
    .innerJoin(categories, eq(categories.id, roles.categoryId))
    .innerJoin(cities, eq(cities.id, roles.cityId))
    .where(
      and(
        onBoardFor(db, talentId),
        input.categories === "mine" && scope.categoryIds.length > 0
          ? inArray(roles.categoryId, scope.categoryIds)
          : undefined,
        input.location === "mine" && scope.city ? eq(roles.cityId, scope.city.cityId) : undefined,
        cursor && after
          ? or(lt(roles.publishedAt, after), and(eq(roles.publishedAt, after), lt(roles.id, cursor.roleId)))
          : undefined,
      ),
    )
    .orderBy(desc(roles.publishedAt), desc(roles.id))
    .limit(input.limit + 1)
  const page = rows.slice(0, input.limit).map(({ raised, ...row }) => ({
    ...row,
    hand: raised
      ? ("raised" as const)
      : scope.categoryIds.includes(row.categoryId)
        ? ("available" as const)
        : ("other_category" as const),
    // Publishing requires a brief, and the database requires a publish time.
    brief: row.brief!,
    rateMin: row.rateMin === null ? null : Number(row.rateMin),
    rateMax: row.rateMax === null ? null : Number(row.rateMax),
    publishedAt: row.publishedAt!.toISOString(),
  }))
  const last = rows.length > input.limit ? page.at(-1) : undefined
  return {
    roles: page,
    nextCursor: last ? { publishedAt: last.publishedAt, roleId: last.id } : null,
    raises,
    mine: { categories: scope.categoryNames, city: scope.city?.cityName ?? null },
  }
}

/** The role as this talent's push names it, or null once it has left their board. */
export async function openRoleOnBoard(db: Reader, talentId: string, roleId: string) {
  const [role] = await db
    .select({ name: roles.name, cityName: cities.name })
    .from(roles)
    .innerJoin(projects, eq(projects.id, roles.projectId))
    .innerJoin(users, eq(users.id, projects.bookerId))
    .innerJoin(cities, eq(cities.id, roles.cityId))
    .where(and(eq(roles.id, roleId), onBoardFor(db, talentId)))
  return role ?? null
}

/**
 * Queues a push to every live talent whose board shows this role before they widen it: their
 * category (or its parent) and their city. Call it in the transaction that publishes. A talent is
 * told about a role once, ever: publishing it again finds their row already there.
 */
export async function announceOpenRole(tx: Pick<Db, "select" | "execute">, roleId: string) {
  const talentUsers = alias(users, "talent_users")
  const matchesCategory = tx
    .select({ id: talentCategories.talentId })
    .from(talentCategories)
    .innerJoin(categories, eq(categories.id, talentCategories.categoryId))
    .where(
      and(
        eq(talentCategories.talentId, talentProfiles.userId),
        or(eq(categories.id, roles.categoryId), eq(categories.parentId, roles.categoryId)),
      ),
    )
  const audience = tx
    .select({
      userId: talentProfiles.userId,
      category: sql`'open_role'::notification_category`,
      subjectId: roles.id,
    })
    .from(roles)
    .innerJoin(projects, eq(projects.id, roles.projectId))
    .innerJoin(users, eq(users.id, projects.bookerId))
    .innerJoin(
      talentProfiles,
      and(
        eq(talentProfiles.status, "live"),
        or(eq(talentProfiles.cityId, roles.cityId), isNull(talentProfiles.cityId)),
      ),
    )
    .innerJoin(talentUsers, and(eq(talentUsers.id, talentProfiles.userId), eq(talentUsers.status, "active")))
    .where(and(eq(roles.id, roleId), onBoardFor(tx, talentProfiles.userId), exists(matchesCategory)))
  // One statement: a popular category can match thousands of talent.
  await tx.execute(sql`
    insert into ${pushNotifications} (user_id, category, subject_id) ${audience}
    on conflict (user_id, category, subject_id) do nothing
  `)
}

/**
 * Records the talent's interest in a role and returns what is left of their week. It sends nothing
 * and creates nothing for the booker. Refuses a hand the role's deck could never show (portfolio
 * not live, or another category), so a raise is never spent for nothing.
 */
export async function raiseHand(db: Db, talentId: string, roleId: string) {
  return db.transaction(async (tx) => {
    // Locking the talent's own row makes their raises take turns, so the count below holds.
    const [profile] = await tx
      .select({ status: talentProfiles.status })
      .from(talentProfiles)
      .where(eq(talentProfiles.userId, talentId))
      .for("update")
    if (profile?.status !== "live") {
      throw new OpenRoleError("Publish your portfolio before you raise a hand", "portfolio_not_live")
    }
    const [role] = await tx
      .select({ categoryId: roles.categoryId })
      .from(roles)
      .innerJoin(projects, eq(projects.id, roles.projectId))
      .innerJoin(users, eq(users.id, projects.bookerId))
      .where(and(eq(roles.id, roleId), onBoardFor(tx, talentId)))
    if (!role) throw new OpenRoleError("This role is no longer open", "role_not_open")
    const [raised] = await tx
      .select({ roleId: raisedHands.roleId })
      .from(raisedHands)
      .where(and(eq(raisedHands.talentId, talentId), eq(raisedHands.roleId, roleId)))
    if (raised) throw new OpenRoleError("You already raised a hand on this role", "already_raised")
    const { categoryIds } = await talentScope(tx, talentId)
    if (!role.categoryId || !categoryIds.includes(role.categoryId)) {
      throw new OpenRoleError("This role is for a category you haven't added in Studio", "category_mismatch")
    }
    const { cap, left } = await raiseAllowance(tx, talentId)
    if (left === 0) {
      throw new OpenRoleError(`You can raise a hand on ${cap} roles a week`, "weekly_cap_reached")
    }
    await tx.insert(raisedHands).values({ talentId, roleId })
    return { raises: await raiseAllowance(tx, talentId) }
  })
}

/**
 * How many bookers of each kind opened a deck in the last week. The app opens one whenever it is
 * used as a booker, so this is booker activity; `users.last_active_at` also moves when the same
 * person uses their talent side. Only approved bookers count: anyone can turn booker mode on, but
 * only they can send an interest. Names nobody, because no booker has agreed to be listed.
 */
export async function whosHiring(db: Db, talentId: string): Promise<WhosHiring> {
  const active = sql<number>`count(*)::int`
  const verticals = await db
    .select({ vertical: bookerProfiles.vertical, active })
    .from(bookerProfiles)
    .innerJoin(users, eq(users.id, bookerProfiles.userId))
    .where(
      and(
        eq(users.status, "active"),
        ne(bookerProfiles.userId, talentId),
        exists(
          db
            .select({ id: verifications.id })
            .from(verifications)
            .where(activeProfessionalApproval(bookerProfiles.userId)),
        ),
        exists(
          db
            .select({ id: deckSessions.id })
            .from(deckSessions)
            .where(
              and(
                eq(deckSessions.bookerId, bookerProfiles.userId),
                gt(deckSessions.startedAt, sql`now() - make_interval(days => ${HIRING_WINDOW_DAYS})`),
              ),
            ),
        ),
      ),
    )
    .groupBy(bookerProfiles.vertical)
    // "Other" last whatever its size; ties keep the enum's order.
    .orderBy(sql`${bookerProfiles.vertical} = 'other'`, desc(active), asc(bookerProfiles.vertical))
  return { verticals }
}

/** Ops takedown. The role and its project stay; only the board listing goes, and stays gone. */
export async function removeFromBoard(
  db: Db,
  adminId: string,
  input: z.output<typeof removeOpenRoleInput>,
) {
  const removed = await db
    .update(roles)
    .set({
      isPublished: false,
      publishedAt: null,
      boardRemovedAt: new Date(),
      boardRemovedBy: adminId,
      boardRemovalReason: input.reason,
      updatedAt: new Date(),
    })
    .where(and(eq(roles.id, input.roleId), eq(roles.isPublished, true)))
    .returning({ id: roles.id })
  if (removed.length === 0) {
    throw new AdminError("This role is not on the open-roles board", "role_not_on_board")
  }
  return { ok: true as const }
}
