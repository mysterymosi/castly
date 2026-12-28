import { schema, type Db } from "@workspace/db"
import {
  professionalVerificationAttemptLimit,
  type ProfessionalQueue,
  type ProfessionalVerificationState,
  type reviewProfessionalVerificationInput,
  type submitProfessionalVerificationInput,
} from "@workspace/schema"
import { and, asc, count, desc, eq, exists, gte, inArray, isNotNull, sql } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import type { z } from "zod"

import { AdminError } from "../admin/errors.js"
import { BookerError } from "./errors.js"
import { isFreeMailDomain } from "./free-mail.js"
import { recordPush } from "../notification/events.js"
import {
  activeProfessionalApproval,
  hasProfessionalApproval,
  latestProfessionalSubmission,
  pendingProfessionalRequest,
} from "./verification.js"

const { bookerProfiles, users, verifications } = schema
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]
type SubmitInput = z.output<typeof submitProfessionalVerificationInput>
type ReviewInput = z.output<typeof reviewProfessionalVerificationInput>
const PAGE_SIZE = 30
/** The window for the median time from submission to decision shown in admin. */
const DECISION_WINDOW_DAYS = 7

function emailDomain(email: string | null | undefined) {
  const domain = email?.split("@").at(-1)?.toLowerCase()
  return domain && /^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/.test(domain) && domain.length <= 96 ? domain : null
}

/** The sign-in email's domain, when it can count as work-email evidence. Free mail never does. */
async function workEmailDomain(db: Pick<Db, "select">, userId: string) {
  const [user] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId))
  const domain = emailDomain(user?.email)
  return domain && !isFreeMailDomain(domain) ? domain : null
}

/** Count name corrections in the current application cycle, across all three methods. */
async function attemptsRemaining(db: Pick<Db, "select">, userId: string) {
  const lastApproval = db.select({ reviewed: sql`max(${verifications.reviewedAt})` })
    .from(verifications)
    .where(and(
      eq(verifications.userId, userId),
      eq(verifications.tier, "professional"),
      eq(verifications.status, "approved"),
    ))
  const [row] = await db.select({ count: count() }).from(verifications).where(and(
    eq(verifications.userId, userId),
    eq(verifications.tier, "professional"),
    eq(verifications.reviewReason, "name_mismatch"),
    sql`${verifications.reviewedAt} > coalesce((${lastApproval}), '-infinity'::timestamptz)`,
  ))
  return Math.max(0, professionalVerificationAttemptLimit - (row?.count ?? 0))
}

export async function getProfessionalVerification(db: Db, userId: string): Promise<ProfessionalVerificationState> {
  const [latest, approved, remaining, domain] = await Promise.all([
    latestProfessionalSubmission(db, userId),
    hasProfessionalApproval(db, userId),
    attemptsRemaining(db, userId),
    workEmailDomain(db, userId),
  ])
  const provider = latest?.provider
  const method = provider === "cac" || provider === "work_email" || provider === "production_history" ? provider : null
  let state: ProfessionalVerificationState["state"] = "not_started"
  if (approved) state = "approved"
  else if (latest?.status === "pending") state = latest.manualReview ? "manual_review" : "pending"
  else if (latest?.status === "rejected" || latest?.withdrawnAt) state = "retry"

  return {
    state,
    method,
    submittedName: latest?.submittedName ?? null,
    reviewReason: latest?.reviewReason ?? null,
    withdrawalReason: approved ? null : (latest?.withdrawalReason ?? null),
    attemptsRemaining: remaining,
    workEmailDomain: domain,
  }
}

async function lockBooker(tx: Tx, userId: string) {
  const [profile] = await tx.select({ userId: bookerProfiles.userId })
    .from(bookerProfiles).where(eq(bookerProfiles.userId, userId)).for("update")
  return !!profile
}

export async function submitProfessionalVerification(db: Db, userId: string, input: SubmitInput) {
  await db.transaction(async (tx) => {
    if (!await lockBooker(tx, userId)) {
      throw new BookerError("Finish your booker profile first", "profile_required")
    }
    const [approval] = await tx.select({ id: verifications.id }).from(verifications)
      .where(activeProfessionalApproval(userId)).limit(1)
    if (approval) return

    let reference: string
    if (input.method === "work_email") {
      const domain = await workEmailDomain(tx, userId)
      if (!domain) throw new BookerError("Choose CAC or production credits to verify", "work_email_unavailable")
      reference = domain.replaceAll(".", "_")
    } else {
      reference = input.reference
    }
    const [pending] = await tx.select().from(verifications)
      .where(pendingProfessionalRequest(userId))
      .orderBy(desc(isNotNull(verifications.provider)), asc(verifications.createdAt))
      .limit(1)
    if (pending?.provider) {
      if (pending.provider === input.method && pending.providerRef === reference && pending.submittedName === input.submittedName) return
      throw new BookerError("A professional verification is already under review", "verification_already_pending")
    }
    const values = {
      provider: input.method,
      providerRef: reference,
      submittedName: input.submittedName,
      manualReview: await attemptsRemaining(tx, userId) === 0,
    }
    if (pending) {
      // The 7.1 placeholder records intent. Queue time starts when evidence arrives.
      await tx.update(verifications).set({ ...values, createdAt: sql`now()` }).where(eq(verifications.id, pending.id))
    } else {
      await tx.insert(verifications).values({ ...values, userId, tier: "professional" })
    }
    await tx.update(bookerProfiles).set({
      verificationRequestedAt: sql`coalesce(${bookerProfiles.verificationRequestedAt}, now())`,
    }).where(eq(bookerProfiles.userId, userId))
  })
  return getProfessionalVerification(db, userId)
}

const inQueue = and(
  eq(verifications.tier, "professional"),
  eq(verifications.status, "pending"),
  isNotNull(verifications.provider),
)

export async function listProfessionalVerifications(db: Db, page: number): Promise<ProfessionalQueue> {
  const phoneApproval = alias(verifications, "phone_approval")
  const withdrawn = alias(verifications, "withdrawn")
  const lastWithdrawal = db
    .select({ reason: withdrawn.withdrawalReason, at: withdrawn.withdrawnAt })
    .from(withdrawn)
    .where(and(eq(withdrawn.userId, verifications.userId), isNotNull(withdrawn.withdrawnAt)))
    .orderBy(desc(withdrawn.withdrawnAt), desc(withdrawn.id))
    .limit(1)
    .as("last_withdrawal")
  const [[statistics], [decisions], rows] = await Promise.all([
    db.select({
      pendingCount: count(),
      medianAgeSeconds: sql<number | null>`(
        percentile_cont(0.5) within group (order by greatest(0, extract(epoch from now() - ${verifications.createdAt})))
      )::integer`,
      measuredAt: sql`now()`.mapWith(verifications.createdAt),
    }).from(verifications).where(inQueue),
    // How fast reviewers decide, which is what an SLA measures. The waiting-age median above
    // resets whenever the queue is cleared.
    db.select({
      decidedCount: count(),
      medianDecisionSeconds: sql<number | null>`(
        percentile_cont(0.5) within group (order by greatest(0, extract(epoch from ${verifications.reviewedAt} - ${verifications.createdAt})))
      )::integer`,
    }).from(verifications).where(and(
      eq(verifications.tier, "professional"),
      inArray(verifications.status, ["approved", "rejected"]),
      isNotNull(verifications.provider),
      gte(verifications.reviewedAt, sql`now() - make_interval(days => ${DECISION_WINDOW_DAYS})`),
    )),
    db.select({
      id: verifications.id,
      method: sql<ProfessionalQueue["entries"][number]["method"]>`${verifications.provider}`,
      reference: verifications.providerRef,
      submittedName: verifications.submittedName,
      companyName: bookerProfiles.companyName,
      manualReview: verifications.manualReview,
      submittedAt: verifications.createdAt,
      // Context for judging whether the evidence belongs to this booker, not just whether it is real.
      signInEmail: users.email,
      accountCreatedAt: users.createdAt,
      phoneConfirmed: exists(db.select({ id: phoneApproval.id }).from(phoneApproval).where(and(
        eq(phoneApproval.userId, verifications.userId),
        eq(phoneApproval.tier, "phone"),
        eq(phoneApproval.status, "approved"),
      ))).mapWith(Boolean),
      withdrawalReason: lastWithdrawal.reason,
      withdrawnAt: lastWithdrawal.at,
    }).from(verifications)
      .innerJoin(users, eq(users.id, verifications.userId))
      .leftJoin(bookerProfiles, eq(bookerProfiles.userId, verifications.userId))
      .leftJoinLateral(lastWithdrawal, sql`true`)
      .where(inQueue)
      .orderBy(asc(verifications.createdAt), asc(verifications.id))
      .limit(PAGE_SIZE + 1)
      .offset(page * PAGE_SIZE),
  ])
  return {
    entries: rows.slice(0, PAGE_SIZE).map(({ withdrawalReason, withdrawnAt, ...row }) => {
      const domain = emailDomain(row.signInEmail)
      return {
        ...row,
        submittedAt: row.submittedAt.toISOString(),
        accountCreatedAt: row.accountCreatedAt.toISOString(),
        previousWithdrawal: withdrawalReason && withdrawnAt
          ? { reason: withdrawalReason, withdrawnAt: withdrawnAt.toISOString() }
          : null,
        freeMail: domain !== null && isFreeMailDomain(domain),
      }
    }),
    pendingCount: statistics!.pendingCount,
    medianAgeSeconds: statistics!.medianAgeSeconds,
    decisionWindowDays: DECISION_WINDOW_DAYS,
    decidedCount: decisions!.decidedCount,
    medianDecisionSeconds: decisions!.medianDecisionSeconds,
    measuredAt: statistics!.measuredAt.toISOString(),
    hasMore: rows.length > PAGE_SIZE,
  }
}

export async function reviewProfessionalVerification(db: Db, reviewerId: string, input: ReviewInput) {
  return db.transaction(async (tx) => {
    const [candidate] = await tx.select({ userId: verifications.userId }).from(verifications)
      .where(and(eq(verifications.id, input.verificationId), inQueue))
    if (!candidate || !await lockBooker(tx, candidate.userId)) {
      throw new AdminError("This verification is no longer in the queue", "verification_not_pending")
    }
    const [request] = await tx.select().from(verifications)
      .where(and(eq(verifications.id, input.verificationId), inQueue)).for("update")
    if (!request || !request.provider) {
      throw new AdminError("This verification is no longer in the queue", "verification_not_pending")
    }
    if (request.userId === reviewerId) {
      throw new AdminError("Ask another admin to review your verification", "verification_self_review")
    }
    if (input.decision === "name_mismatch" && request.manualReview) {
      throw new AdminError("Choose a final decision for this manual review", "verification_manual_decision")
    }
    const approved = input.decision === "approve"
    // Keep a reviewed outcome for each attempt, including the mismatch that hands off to manual review.
    await tx.update(verifications).set({
      status: approved ? "approved" : "rejected",
      reviewReason: input.decision === "approve" ? null : input.decision,
      reviewedAt: sql`now()`,
      reviewedBy: reviewerId,
    }).where(eq(verifications.id, request.id))
    if (input.decision === "name_mismatch" && await attemptsRemaining(tx, request.userId) === 0) {
      // No push: the booker has nothing to do until a reviewer makes the final decision.
      await tx.insert(verifications).values({
        userId: request.userId,
        tier: "professional",
        provider: request.provider,
        providerRef: request.providerRef,
        submittedName: request.submittedName,
        manualReview: true,
      })
    } else {
      await recordPush(tx, "verification", request.id, [request.userId])
    }
    return { ok: true as const }
  })
}
