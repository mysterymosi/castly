import { schema, type Db } from "@workspace/db"
import type { browseOpenRolesInput, OpenRoleList, removeOpenRoleInput } from "@workspace/schema"
import { and, asc, desc, eq, exists, inArray, lt, ne, not, or } from "drizzle-orm"
import type { z } from "zod"

import { AdminError } from "../admin/errors.js"
import { activeProfessionalApproval } from "../booker/verification.js"

const { blocks, categories, cities, projects, roles, talentCategories, talentProfiles, users, verifications } = schema

/** The talent's city and categories. Both may be empty: talent mode comes before a profile. */
async function talentScope(db: Db, talentId: string) {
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
 * Published roles, newest first, in the talent's own categories and city unless they widen either.
 * Leaves out roles whose category or city was deleted, a suspended booker's roles, the caller's
 * own (one account can be both talent and booker), and any across a block in either direction.
 */
export async function browseOpenRoles(
  db: Db,
  talentId: string,
  input: z.output<typeof browseOpenRolesInput>,
): Promise<OpenRoleList> {
  const scope = await talentScope(db, talentId)
  const { cursor } = input
  const after = cursor ? new Date(cursor.publishedAt) : null
  const blocked = db
    .select({ id: blocks.blockerId })
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, talentId), eq(blocks.blockedId, projects.bookerId)),
        and(eq(blocks.blockerId, projects.bookerId), eq(blocks.blockedId, talentId)),
      ),
    )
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
    })
    .from(roles)
    .innerJoin(projects, eq(projects.id, roles.projectId))
    .innerJoin(users, eq(users.id, projects.bookerId))
    .innerJoin(categories, eq(categories.id, roles.categoryId))
    .innerJoin(cities, eq(cities.id, roles.cityId))
    .where(
      and(
        eq(roles.isPublished, true),
        eq(users.status, "active"),
        ne(projects.bookerId, talentId),
        not(exists(blocked)),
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
  const page = rows.slice(0, input.limit).map((row) => ({
    ...row,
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
    mine: { categories: scope.categoryNames, city: scope.city?.cityName ?? null },
  }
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
