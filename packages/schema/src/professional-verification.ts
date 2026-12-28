import { z } from "zod"

export const professionalMethods = ["cac", "work_email", "production_history"] as const
export const professionalMethodLabels = {
  cac: "CAC registration",
  work_email: "Work email",
  production_history: "Production credits",
} as const
export const professionalVerificationAttemptLimit = 3
const method = z.enum(professionalMethods)
const submittedName = z.string().trim().min(2, "Enter the name shown on your evidence").max(120)
  .refine((name) => !/[:\/\\\r\n]/.test(name), "Enter the name shown on your evidence")
const registrationNumber = z.string().trim().max(40)
  .transform((value) => value.toUpperCase().replace(/[ -]/g, ""))
  .pipe(z.string().regex(/^[A-Z]{0,5}[0-9]{3,30}$/, "Enter a CAC registration number, such as RC123456"))

/** Store an opaque public credit ID, with a prefix for video IDs. */
const creditReference = z.string().trim().max(500).transform((value) => {
  if (/^(nm|tt)\d{5,12}$/.test(value)) return value
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null
  if (url.hostname === "www.imdb.com" || url.hostname === "imdb.com") {
    return /^\/(?:name\/(nm\d{5,12})|title\/(tt\d{5,12}))\/?$/.exec(url.pathname)?.slice(1).find(Boolean) ?? null
  }
  let videoId: string | null = null
  if (url.hostname === "youtu.be") videoId = url.pathname.slice(1)
  if ((url.hostname === "www.youtube.com" || url.hostname === "youtube.com") && url.pathname === "/watch") {
    videoId = url.searchParams.get("v")
  }
  return videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId) ? `yt-${videoId}` : null
}).pipe(z.string({ error: "Enter a public IMDb credit or YouTube video link" }))

export const submitProfessionalVerificationInput = z.discriminatedUnion("method", [
  z.object({ method: z.literal("cac"), submittedName, reference: registrationNumber }),
  z.object({ method: z.literal("work_email"), submittedName }),
  z.object({ method: z.literal("production_history"), submittedName, reference: creditReference }),
])

export const professionalReviewReasonSchema = z.enum(["name_mismatch", "insufficient_evidence"])
/** Why ops withdrew an approval. The booker sees it, so keep each one something they can act on. */
export const professionalWithdrawalReasons = ["evidence_not_theirs", "no_longer_valid", "misconduct"] as const
const withdrawalReason = z.enum(professionalWithdrawalReasons)

export const professionalVerificationStateSchema = z.object({
  state: z.enum(["not_started", "pending", "manual_review", "approved", "retry"]),
  method: method.nullable(),
  submittedName: z.string().nullable(),
  reviewReason: professionalReviewReasonSchema.nullable(),
  /** Set while the booker's latest submission is an approval that ops withdrew; `state` is `retry`. */
  withdrawalReason: withdrawalReason.nullable(),
  attemptsRemaining: z.number().int().nonnegative(),
  workEmailDomain: z.string().nullable(),
})

export const reviewProfessionalVerificationInput = z.object({
  verificationId: z.uuid(),
  decision: z.enum(["approve", "name_mismatch", "insufficient_evidence"]),
})

export const withdrawVerificationInput = z.object({ verificationId: z.uuid(), reason: withdrawalReason })

export const professionalQueueInput = z.object({
  page: z.number().int().nonnegative().max(10_000).default(0),
})

export const professionalQueueSchema = z.object({
  entries: z.array(z.object({
    id: z.uuid(),
    method,
    submittedName: z.string().nullable(),
    companyName: z.string().nullable(),
    reference: z.string().nullable(),
    manualReview: z.boolean(),
    submittedAt: z.iso.datetime(),
    /** Reviewer context: the evidence can be real and still belong to someone else. */
    signInEmail: z.string().nullable(),
    freeMail: z.boolean(),
    phoneConfirmed: z.boolean(),
    accountCreatedAt: z.iso.datetime(),
    /** The last time ops withdrew this booker's verification, if they ever did. */
    previousWithdrawal: z.object({ reason: withdrawalReason, withdrawnAt: z.iso.datetime() }).nullable(),
  })),
  pendingCount: z.number().int().nonnegative(),
  /** Median age of submissions waiting now. */
  medianAgeSeconds: z.number().int().nonnegative().nullable(),
  /** Median time from submission to decision over the last `decisionWindowDays`. */
  decisionWindowDays: z.number().int().positive(),
  decidedCount: z.number().int().nonnegative(),
  medianDecisionSeconds: z.number().int().nonnegative().nullable(),
  measuredAt: z.iso.datetime(),
  hasMore: z.boolean(),
})

export const professionalApprovalsInput = z.object({
  view: z.enum(["verified", "withdrawn"]),
  /** Matches part of the submitted name, company or sign-in email. */
  query: z.string().trim().min(2).max(120).optional(),
  page: z.number().int().nonnegative().max(10_000).default(0),
})

export const professionalApprovalSchema = z.object({
  id: z.uuid(),
  method,
  reference: z.string().nullable(),
  submittedName: z.string().nullable(),
  companyName: z.string().nullable(),
  signInEmail: z.string().nullable(),
  approvedAt: z.iso.datetime(),
  approvedBy: z.string().nullable(),
  /** Roles a withdrawal would take off the open-roles board. */
  publishedRoles: z.number().int().nonnegative(),
  withdrawal: z.object({
    reason: withdrawalReason,
    withdrawnAt: z.iso.datetime(),
    withdrawnBy: z.string().nullable(),
  }).nullable(),
})

export const professionalApprovalsSchema = z.object({
  entries: z.array(professionalApprovalSchema),
  hasMore: z.boolean(),
})

export type ProfessionalWithdrawalReason = z.infer<typeof withdrawalReason>
export type ProfessionalApproval = z.infer<typeof professionalApprovalSchema>
export type ProfessionalApprovals = z.infer<typeof professionalApprovalsSchema>
export type ProfessionalVerificationState = z.infer<typeof professionalVerificationStateSchema>
export type ProfessionalQueue = z.infer<typeof professionalQueueSchema>
