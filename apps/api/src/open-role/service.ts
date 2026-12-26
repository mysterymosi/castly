import { schema, type Db } from "@workspace/db"
import type { OpenRole, removeOpenRoleInput } from "@workspace/schema"
import { and, desc, eq, exists } from "drizzle-orm"
import type { z } from "zod"

import { AdminError } from "../admin/errors.js"
import { activeProfessionalApproval } from "../booker/verification.js"

const { categories, cities, projects, roles, users, verifications } = schema

const BOARD_LIMIT = 50

/**
 * Published roles, newest first. The inner joins leave out a role whose category or city was
 * deleted, and a suspended booker's roles.
 */
export async function listOpenRoles(db: Db): Promise<OpenRole[]> {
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
    .where(and(eq(roles.isPublished, true), eq(users.status, "active")))
    .orderBy(desc(roles.publishedAt), desc(roles.id))
    .limit(BOARD_LIMIT)
  return rows.map((row) => ({
    ...row,
    // Publishing requires a brief, and the database requires a publish time.
    brief: row.brief!,
    rateMin: row.rateMin === null ? null : Number(row.rateMin),
    rateMax: row.rateMax === null ? null : Number(row.rateMax),
    publishedAt: row.publishedAt!.toISOString(),
  }))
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
