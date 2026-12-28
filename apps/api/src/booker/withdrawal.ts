import { schema, type Db } from "@workspace/db"
import type {
  ProfessionalApproval,
  ProfessionalApprovals,
  professionalApprovalsInput,
  withdrawVerificationInput,
} from "@workspace/schema"
import { and, count, desc, eq, exists, ilike, isNotNull, or, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import type { z } from "zod"

import { AdminError } from "../admin/errors.js"
import { replacePush } from "../notification/events.js"
import { likeEscape } from "../search/like.js"
import { activeProfessionalApproval } from "./verification.js"

const { bookerProfiles, interests, projects, roles, users, verifications } = schema

const PAGE_SIZE = 30

/**
 * Takes back a booker's professional approval, and what it let them put in front of talent: their
 * published roles come off the board and their unanswered interests close. Matches and chats stay.
 * The booker may apply again.
 */
export async function withdrawVerification(
  db: Db,
  adminId: string,
  { verificationId, reason }: z.output<typeof withdrawVerificationInput>,
) {
  return db.transaction(async (tx) => {
    const notActive = () => new AdminError("This verification is no longer active", "verification_not_active")
    const [target] = await tx.select({ userId: verifications.userId }).from(verifications)
      .where(eq(verifications.id, verificationId))
    if (!target) throw notActive()
    const { userId } = target
    // Not a plain `for update`: a talent accepting an interest holds that row, and their new match
    // then needs a foreign-key lock on this one. Each would wait for the other.
    await tx.select({ userId: bookerProfiles.userId }).from(bookerProfiles)
      .where(eq(bookerProfiles.userId, userId)).for("no key update")
    const active = await tx.select({ id: verifications.id }).from(verifications)
      .where(activeProfessionalApproval(userId))
      .orderBy(desc(verifications.createdAt), desc(verifications.id))
    if (!active.some((row) => row.id === verificationId)) throw notActive()

    const now = new Date()
    await tx.update(verifications)
      .set({ withdrawnAt: now, withdrawnBy: adminId, withdrawalReason: reason })
      .where(activeProfessionalApproval(userId))
    await tx.update(roles)
      .set({ isPublished: false, publishedAt: null, updatedAt: now })
      .where(and(
        eq(roles.isPublished, true),
        exists(tx.select({ id: projects.id }).from(projects)
          .where(and(eq(projects.id, roles.projectId), eq(projects.bookerId, userId)))),
      ))
    await tx.update(interests)
      .set({ status: "expired" })
      .where(and(eq(interests.bookerId, userId), eq(interests.status, "pending")))
    // The newest one, because that is the result the booker's app shows.
    await replacePush(tx, "verification", active[0]!.id, userId)
    return { ok: true as const }
  })
}

/** Bookers who are verified now, or the history of approvals ops have withdrawn. Newest first. */
export async function listApprovals(
  db: Db,
  { view, query, page }: z.output<typeof professionalApprovalsInput>,
): Promise<ProfessionalApprovals> {
  const approvers = alias(users, "approvers")
  const withdrawers = alias(users, "withdrawers")
  const approvedAt = sql`coalesce(${verifications.reviewedAt}, ${verifications.createdAt})`.mapWith(verifications.createdAt)
  const pattern = query === undefined ? undefined : `%${likeEscape(query)}%`
  const publishedRoles = db.select({ total: count() }).from(roles)
    .innerJoin(projects, eq(projects.id, roles.projectId))
    .where(and(eq(projects.bookerId, verifications.userId), eq(roles.isPublished, true)))
  const rows = await db
    .select({
      id: verifications.id,
      method: sql<ProfessionalApproval["method"]>`${verifications.provider}`,
      reference: verifications.providerRef,
      submittedName: verifications.submittedName,
      companyName: bookerProfiles.companyName,
      signInEmail: users.email,
      approvedAt,
      approvedBy: approvers.email,
      publishedRoles: sql`(${publishedRoles})`.mapWith(Number),
      reason: verifications.withdrawalReason,
      withdrawnAt: verifications.withdrawnAt,
      withdrawnBy: withdrawers.email,
    })
    .from(verifications)
    .innerJoin(users, eq(users.id, verifications.userId))
    .leftJoin(bookerProfiles, eq(bookerProfiles.userId, verifications.userId))
    .leftJoin(approvers, eq(approvers.id, verifications.reviewedBy))
    .leftJoin(withdrawers, eq(withdrawers.id, verifications.withdrawnBy))
    .where(and(
      view === "verified" ? activeProfessionalApproval(users.id) : isNotNull(verifications.withdrawnAt),
      pattern === undefined ? undefined : or(
        ilike(verifications.submittedName, pattern),
        ilike(bookerProfiles.companyName, pattern),
        ilike(users.email, pattern),
      ),
    ))
    .orderBy(desc(view === "verified" ? approvedAt : verifications.withdrawnAt), desc(verifications.id))
    .limit(PAGE_SIZE + 1)
    .offset(page * PAGE_SIZE)
  return {
    entries: rows.slice(0, PAGE_SIZE).map(({ approvedAt: approved, reason, withdrawnAt, withdrawnBy, ...row }) => ({
      ...row,
      approvedAt: approved.toISOString(),
      withdrawal: reason && withdrawnAt ? { reason, withdrawnAt: withdrawnAt.toISOString(), withdrawnBy } : null,
    })),
    hasMore: rows.length > PAGE_SIZE,
  }
}
