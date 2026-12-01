import { schema, type Db } from "@workspace/db"
import { and, eq, exists, gt, isNull, or, sql, type SQLWrapper } from "drizzle-orm"

const { verifications } = schema

function professionalRecord(userId: string | SQLWrapper) {
  return and(eq(verifications.userId, userId), eq(verifications.tier, "professional"))
}

export function activeProfessionalApproval(userId: string | SQLWrapper) {
  return and(
    professionalRecord(userId),
    eq(verifications.status, "approved"),
    or(isNull(verifications.expiresAt), gt(verifications.expiresAt, sql`now()`)),
  )
}

export function pendingProfessionalRequest(userId: string | SQLWrapper) {
  return and(professionalRecord(userId), eq(verifications.status, "pending"))
}

export async function hasProfessionalApproval(db: Pick<Db, "select">, userId: string) {
  const [row] = await db
    .select({ id: verifications.id })
    .from(verifications)
    .where(activeProfessionalApproval(userId))
    .limit(1)
  return !!row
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
