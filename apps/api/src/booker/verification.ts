import { schema, type Db } from "@workspace/db"
import { and, desc, eq, exists, gt, isNotNull, isNull, or, sql, type SQLWrapper } from "drizzle-orm"

import { BookerError } from "./errors.js"

const { bookerProfiles, verifications } = schema
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]

function professionalRecord(userId: string | SQLWrapper) {
  return and(eq(verifications.userId, userId), eq(verifications.tier, "professional"))
}

export function activeProfessionalApproval(userId: string | SQLWrapper) {
  return and(
    professionalRecord(userId),
    eq(verifications.status, "approved"),
    isNull(verifications.withdrawnAt),
    or(isNull(verifications.expiresAt), gt(verifications.expiresAt, sql`now()`)),
  )
}

export function pendingProfessionalRequest(userId: string | SQLWrapper) {
  return and(professionalRecord(userId), eq(verifications.status, "pending"))
}

/** The booker's newest professional record with evidence, whatever its outcome. */
export async function latestProfessionalSubmission(db: Pick<Db, "select">, userId: string) {
  const [latest] = await db.select().from(verifications)
    .where(and(professionalRecord(userId), isNotNull(verifications.provider)))
    .orderBy(desc(verifications.createdAt), desc(verifications.id))
    .limit(1)
  return latest
}

export async function hasProfessionalApproval(db: Pick<Db, "select">, userId: string) {
  const [row] = await db
    .select({ id: verifications.id })
    .from(verifications)
    .where(activeProfessionalApproval(userId))
    .limit(1)
  return !!row
}

/**
 * Checks approval and holds it until the transaction ends. A request passes the access check before
 * its transaction starts, so without this it could send an interest or message, or publish a role,
 * just after a withdrawal. Call it before taking any other lock: a withdrawal locks this row first.
 */
export async function assertApprovedForUpdate(tx: Tx, bookerId: string) {
  await tx.select({ userId: bookerProfiles.userId }).from(bookerProfiles)
    .where(eq(bookerProfiles.userId, bookerId)).for("share")
  if (!await hasProfessionalApproval(tx, bookerId)) {
    throw new BookerError("Professional verification is required", "approval_required")
  }
}

/** Use the current approval for booker badges and controls. Keep the legacy lower tiers. */
export function effectiveBookerTier(db: Db) {
  const tier = schema.bookerProfiles.verificationTier
  const approved = exists(db.select({ id: verifications.id }).from(verifications)
    .where(activeProfessionalApproval(schema.bookerProfiles.userId)))
  return sql<(typeof schema.verificationTier.enumValues)[number]>`case
    when ${approved} then 'professional'
    when ${tier} = 'professional' then 'phone'
    else ${tier}
  end`
}
