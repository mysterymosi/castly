import { schema, type Db } from "@workspace/db"
import type { AdminOpenRoles, adminOpenRolesInput, removeOpenRoleInput } from "@workspace/schema"
import { and, desc, eq, exists, isNotNull, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import type { z } from "zod"

import { AdminError } from "../admin/errors.js"
import { activeProfessionalApproval } from "../booker/verification.js"
import { boardVisible } from "./service.js"

const { bookerProfiles, categories, cities, projects, roles, users, verifications } = schema

const PAGE_SIZE = 30

/**
 * Briefs for ops to review. Published ones are ordered by last change, not publish time, so a brief
 * edited after it was checked comes back to the top. Includes roles talent can't see now (shoot
 * over, booker suspended), because a date change or a lifted suspension brings those back.
 */
export async function listForModeration(
  db: Db,
  { view, page }: z.output<typeof adminOpenRolesInput>,
): Promise<AdminOpenRoles> {
  const removers = alias(users, "removers")
  const rows = await db
    .select({
      id: roles.id,
      name: roles.name,
      brief: roles.brief,
      categoryName: categories.name,
      cityName: cities.name,
      bookerId: projects.bookerId,
      bookerEmail: users.email,
      companyName: bookerProfiles.companyName,
      verified: exists(
        db
          .select({ id: verifications.id })
          .from(verifications)
          .where(activeProfessionalApproval(projects.bookerId)),
      ).mapWith(Boolean),
      publishedAt: roles.publishedAt,
      // Publishing sets both times, a moment apart.
      editedSincePublish: sql<boolean>`coalesce(${roles.updatedAt} > ${roles.publishedAt} + interval '1 second', false)`,
      // The board also needs a category and city, and either can be deleted under a role.
      visible: sql<boolean>`(${boardVisible()} and ${categories.id} is not null and ${cities.id} is not null)`,
      reason: roles.boardRemovalReason,
      removedAt: roles.boardRemovedAt,
      removedBy: removers.email,
    })
    .from(roles)
    .innerJoin(projects, eq(projects.id, roles.projectId))
    .innerJoin(users, eq(users.id, projects.bookerId))
    .leftJoin(bookerProfiles, eq(bookerProfiles.userId, projects.bookerId))
    .leftJoin(categories, eq(categories.id, roles.categoryId))
    .leftJoin(cities, eq(cities.id, roles.cityId))
    .leftJoin(removers, eq(removers.id, roles.boardRemovedBy))
    .where(view === "published" ? eq(roles.isPublished, true) : isNotNull(roles.boardRemovedAt))
    .orderBy(desc(view === "published" ? roles.updatedAt : roles.boardRemovedAt), desc(roles.id))
    .limit(PAGE_SIZE + 1)
    .offset(page * PAGE_SIZE)
  return {
    entries: rows
      .slice(0, PAGE_SIZE)
      .map(({ bookerId, bookerEmail, companyName, verified, publishedAt, reason, removedAt, removedBy, ...row }) => ({
        ...row,
        booker: { id: bookerId, email: bookerEmail, companyName, verified },
        publishedAt: publishedAt?.toISOString() ?? null,
        removal: reason && removedAt ? { reason, removedAt: removedAt.toISOString(), removedBy } : null,
      })),
    hasMore: rows.length > PAGE_SIZE,
  }
}

/** Ops takedown. The role and its project stay; only the board listing goes. */
export async function removeFromBoard(db: Db, adminId: string, input: z.output<typeof removeOpenRoleInput>) {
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

/**
 * Undoes a takedown. It does not publish the role: the booker may have changed it since, and only
 * `role.publish` puts a role on the board.
 */
export async function liftRemoval(db: Db, roleId: string) {
  const lifted = await db
    .update(roles)
    .set({ boardRemovedAt: null, boardRemovedBy: null, boardRemovalReason: null, updatedAt: new Date() })
    .where(and(eq(roles.id, roleId), isNotNull(roles.boardRemovedAt)))
    .returning({ id: roles.id })
  if (lifted.length === 0) throw new AdminError("This role's removal was already lifted", "role_not_removed")
  return { ok: true as const }
}
