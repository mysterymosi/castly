import { schema } from "@workspace/db"
import { eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { booker, caller, cleanupDeckFixtures, liveTalent, newUser, world, type World } from "../test/deck-fixtures.js"

async function unverifiedBooker(w: World, label: string) {
  const b = await booker(w, label)
  await db.delete(schema.verifications).where(eq(schema.verifications.userId, b.userId))
  return b
}

async function newReviewer(label: string) {
  const reviewerId = await newUser(label)
  await db.insert(schema.userModes).values({ userId: reviewerId, mode: "admin" })
  return { reviewerId, api: caller(reviewerId).admin.verification }
}

describe("professional booker verification", () => {
  afterEach(cleanupDeckFixtures)

  it.each([
    [{ method: "cac", reference: "RC 123456" }, "RC123456"],
    [{ method: "production_history", reference: "https://www.imdb.com/name/nm1234567/?ref_=test" }, "nm1234567"],
  ] as const)("turns a %j approval into swipe access", async (evidence, reference) => {
    const w = await world()
    await liveTalent(w, "verification-deck")
    const b = await unverifiedBooker(w, "verification-applicant")
    const { reviewerId, api: reviewer } = await newReviewer("verification-reviewer")
    const flow = b.api.booker.professionalVerification
    const { sessionId } = await b.api.deck.start({ filters: w.filters })
    const { cards } = await b.api.deck.next({ sessionId, limit: 5 })
    const swipe = { sessionId, position: cards[0]!.position, direction: "interest" } as const

    // Backfilled 7.1 placeholders need evidence before they can be reviewed.
    await b.api.booker.submitVerification()
    await expect(flow.status()).resolves.toMatchObject({ state: "not_started" })
    expect((await reviewer.queue({})).entries).toEqual([])

    const submission = { ...evidence, submittedName: "Lagos Pictures" }
    const outcomes = await Promise.all([flow.submit(submission), flow.submit(submission)])
    expect(outcomes).toEqual([expect.objectContaining({ state: "pending" }), expect.objectContaining({ state: "pending" })])
    await expect(b.api.deck.swipe(swipe)).rejects.toMatchObject({ code: "FORBIDDEN" })
    await expect(b.api.admin.verification.queue({})).rejects.toMatchObject({ code: "FORBIDDEN" })

    const queue = await reviewer.queue({})
    expect(queue.entries).toEqual([expect.objectContaining({ method: evidence.method, reference })])
    expect(queue.pendingCount).toBe(1)
    expect(queue.medianAgeSeconds).toEqual(expect.any(Number))
    const verificationId = queue.entries[0]!.id
    const approval = { verificationId, decision: "approve" } as const
    await expect(b.api.admin.verification.review(approval)).rejects.toMatchObject({ code: "FORBIDDEN" })
    await expect(reviewer.review(approval)).resolves.toEqual({ ok: true })
    await expect(reviewer.review(approval)).rejects.toMatchObject({ code: "CONFLICT" })
    await expect(flow.status()).resolves.toMatchObject({ state: "approved" })
    await expect(b.api.deck.swipe(swipe)).resolves.toMatchObject({ shortlistId: expect.any(String) })
    const [record] = await db.select().from(schema.verifications).where(eq(schema.verifications.id, verificationId))
    expect(record).toMatchObject({ status: "approved", reviewedBy: reviewerId, reviewedAt: expect.any(Date) })
  })

  it("accepts two name corrections and moves the third mismatch into manual review", async () => {
    const w = await world()
    const b = await unverifiedBooker(w, "verification-retry")
    const { api: reviewer } = await newReviewer("verification-manual")
    const flow = b.api.booker.professionalVerification

    for (let attempt = 1; attempt <= 3; attempt++) {
      await flow.submit({ method: "cac", reference: "RC123456", submittedName: `Lagos Pictures ${attempt}` })
      const { entries } = await reviewer.queue({})
      expect(entries).toHaveLength(1)
      await reviewer.review({ verificationId: entries[0]!.id, decision: "name_mismatch" })
      expect(await flow.status()).toMatchObject({
        state: attempt === 3 ? "manual_review" : "retry",
        reviewReason: attempt === 3 ? null : "name_mismatch",
        attemptsRemaining: 3 - attempt,
      })
    }

    const { entries } = await reviewer.queue({})
    expect(entries).toEqual([expect.objectContaining({
      manualReview: true, reference: "RC123456", submittedName: "Lagos Pictures 3",
    })])
    const verificationId = entries[0]!.id
    await expect(reviewer.review({ verificationId, decision: "name_mismatch" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    })
    await reviewer.review({ verificationId, decision: "approve" })
    const outcomes = await db.select().from(schema.verifications).where(eq(schema.verifications.userId, b.userId))
    expect(outcomes.filter((row) => row.reviewReason === "name_mismatch")).toHaveLength(3)
    expect(outcomes.filter((row) => row.manualReview)).toMatchObject([{ status: "approved" }])
  })

  it("derives work email from a company account, shows reviewer context, and measures queue times", async () => {
    const w = await world()
    const first = await unverifiedBooker(w, "verification-email")
    const second = await unverifiedBooker(w, "verification-video")
    const { api: reviewer } = await newReviewer("verification-queue-age")
    // A development database can hold real decisions from this week.
    const { decidedCount: decidedBefore } = await reviewer.queue({})
    await db.update(schema.users).set({ email: "producer@studio.example" }).where(eq(schema.users.id, first.userId))
    await first.api.booker.professionalVerification.submit({ method: "work_email", submittedName: "Studio" })
    await expect(second.api.booker.professionalVerification.submit({
      method: "production_history", submittedName: "Producer", reference: "https://example.com/passport.jpg",
    })).rejects.toMatchObject({ code: "BAD_REQUEST" })
    // A consumer mailbox is never work-email evidence, whatever company name is typed.
    await db.update(schema.users).set({ email: "Producer@GMAIL.com" }).where(eq(schema.users.id, second.userId))
    await expect(second.api.booker.professionalVerification.status())
      .resolves.toMatchObject({ workEmailDomain: null })
    await expect(second.api.booker.professionalVerification.submit({ method: "work_email", submittedName: "Netflix" }))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" })
    await second.api.booker.professionalVerification.submit({
      method: "production_history", submittedName: "Producer", reference: "https://youtu.be/dQw4w9WgXcQ?si=tracking",
    })
    await db.insert(schema.verifications).values({
      userId: second.userId, tier: "phone", provider: "supabase_phone_otp", providerRef: second.userId, status: "approved",
    })
    await db.update(schema.verifications).set({ createdAt: new Date(Date.now() - 3_600_000) })
      .where(eq(schema.verifications.userId, first.userId))
    await db.update(schema.verifications).set({ createdAt: new Date(Date.now() - 600_000) })
      .where(eq(schema.verifications.userId, second.userId))

    const queue = await reviewer.queue({})
    expect(queue.pendingCount).toBe(2)
    expect(queue.entries.map((entry) => entry.reference)).toEqual(["studio_example", "yt-dQw4w9WgXcQ"])
    expect(queue.medianAgeSeconds).toBeGreaterThanOrEqual(2100)
    expect(queue.medianAgeSeconds).toBeLessThan(2110)
    // Reviewers see who is behind each submission, not only the evidence.
    expect(queue.entries).toMatchObject([
      { signInEmail: "producer@studio.example", freeMail: false, phoneConfirmed: false },
      { signInEmail: "Producer@GMAIL.com", freeMail: true, phoneConfirmed: true },
    ])
    expect(Date.parse(queue.entries[0]!.accountCreatedAt)).toBeLessThanOrEqual(Date.parse(queue.measuredAt))
    expect(queue).toMatchObject({ decisionWindowDays: 7, decidedCount: decidedBefore })
    if (decidedBefore === 0) expect(queue.medianDecisionSeconds).toBeNull()

    await reviewer.review({ verificationId: queue.entries[0]!.id, decision: "insufficient_evidence" })
    // The decision median measures submission to decision, and survives the queue emptying.
    await reviewer.review({ verificationId: queue.entries[1]!.id, decision: "approve" })
    const decided = await reviewer.queue({})
    expect(decided).toMatchObject({ pendingCount: 0, medianAgeSeconds: null, decidedCount: decidedBefore + 2 })
    if (decidedBefore === 0) {
      expect(decided.medianDecisionSeconds).toBeGreaterThanOrEqual(2100)
      expect(decided.medianDecisionSeconds).toBeLessThan(2110)
    }
    await expect(first.api.booker.professionalVerification.status()).resolves.toMatchObject({
      state: "retry", reviewReason: "insufficient_evidence", attemptsRemaining: 3,
    })
  })
})
