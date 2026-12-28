import { schema, type Db } from "@workspace/db"

import { latestProfessionalSubmission } from "./verification.js"

type Verification = typeof schema.verifications.$inferSelect

function resultText(row: Verification) {
  if (row.withdrawnAt) return "Your professional verification was withdrawn. Open Castly to see why."
  if (row.status === "approved") return "You’re verified. You can now contact talent and publish roles."
  if (row.status !== "rejected") return null
  return row.reviewReason === "name_mismatch"
    ? "The name on your verification didn’t match your evidence. Open Castly to correct it."
    : "We couldn’t verify you from that evidence. Open Castly to try again."
}

/**
 * The result as it stands when the push goes out. Null once the booker has submitted again, so an
 * old rejection never arrives while new evidence is under review.
 */
export async function verificationPushBody(db: Db, userId: string, verificationId: string) {
  const latest = await latestProfessionalSubmission(db, userId)
  return latest?.id === verificationId ? resultText(latest) : null
}
