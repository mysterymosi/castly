import { randomUUID } from "node:crypto"

import { schema } from "@workspace/db"
import { and, eq } from "drizzle-orm"
import { PgBoss } from "pg-boss"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { db } from "../db.js"
import { deliverPush } from "../notification/expo.js"
import { fanoutPush, pushQueue, type PushJob } from "../notification/fanout.js"
import { createDeliveryQueues } from "../notification/worker.js"
import { booker, caller, cleanupDeckFixtures, newUser, tag, world } from "../test/deck-fixtures.js"

const boss = new PgBoss({
  connectionString: process.env.DATABASE_API_URL,
  schema: "castly_jobs",
  createSchema: false,
  schedule: false,
  supervise: false,
})

type Push = { body: string; data: { category: string; subjectId: string } }

/** This user's queued pushes, taken off the queue. */
async function queuedFor(userId: string) {
  await fanoutPush(db, boss)
  const jobs = await boss.fetch<PushJob>(pushQueue, { batchSize: 100 })
  for (const job of jobs) await boss.complete(pushQueue, job.id)
  return jobs.map((job) => job.data).filter((data) => data.userId === userId)
}

/** What reaches the phone when these jobs run. */
async function deliver(jobs: PushJob[]) {
  const send = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ data: { status: "error" } }))
  vi.stubGlobal("fetch", send)
  for (const job of jobs) await deliverPush(db, boss, job)
  vi.unstubAllGlobals()
  return send.mock.calls.map(([, init]) => {
    const { body, data } = JSON.parse(String(init!.body)) as Push
    return { body, data }
  })
}

/** An unverified booker with a registered phone, and a reviewer. */
async function applicant() {
  const b = await booker(await world(), `result-${tag()}`)
  await db.delete(schema.verifications).where(eq(schema.verifications.userId, b.userId))
  await b.api.notification.registerDevice({ token: `ExpoPushToken[${randomUUID()}]`, platform: "ios" })
  const adminId = await newUser(`result-admin-${tag()}`)
  await db.insert(schema.userModes).values({ userId: adminId, mode: "admin" })
  const admin = caller(adminId).admin.verification
  /** Submits evidence and returns the id under review. */
  async function submit() {
    await b.api.booker.professionalVerification.submit({ method: "cac", reference: "RC123456", submittedName: "Lagos Pictures" })
    return pendingId()
  }
  async function pendingId() {
    const [row] = await db.select({ id: schema.verifications.id }).from(schema.verifications)
      .where(and(eq(schema.verifications.userId, b.userId), eq(schema.verifications.status, "pending")))
    return row!.id
  }
  return { ...b, admin, submit, pendingId }
}

const approvedBody = "You’re verified. You can now contact talent and publish roles."
const withdrawnBody = "Your professional verification was withdrawn. Open Castly to see why."

describe("verification result notifications", () => {
  beforeAll(async () => {
    await boss.start()
    await createDeliveryQueues(boss)
  })
  afterEach(async () => {
    vi.unstubAllGlobals()
    await cleanupDeckFixtures()
  })
  afterAll(() => boss.stop())

  it.each([
    ["approve", approvedBody],
    ["name_mismatch", "The name on your verification didn’t match your evidence. Open Castly to correct it."],
    ["insufficient_evidence", "We couldn’t verify you from that evidence. Open Castly to try again."],
  ] as const)("tells the booker about %s once", async (decision, body) => {
    const a = await applicant()
    const verificationId = await a.submit()
    await a.admin.review({ verificationId, decision })
    await expect(a.admin.review({ verificationId, decision })).rejects.toMatchObject({ code: "CONFLICT" })
    expect(await deliver(await queuedFor(a.userId))).toEqual([
      { body, data: { category: "verification", subjectId: verificationId } },
    ])
    expect(await queuedFor(a.userId)).toEqual([])
  })

  it("tells the booker about a withdrawal after telling them about the approval", async () => {
    const a = await applicant()
    const verificationId = await a.submit()
    await a.admin.review({ verificationId, decision: "approve" })
    expect((await deliver(await queuedFor(a.userId))).map((push) => push.body)).toEqual([approvedBody])
    await a.admin.withdraw({ verificationId, reason: "misconduct" })
    expect((await deliver(await queuedFor(a.userId))).map((push) => push.body)).toEqual([withdrawnBody])
  })

  it("sends only the withdrawal when it follows the approval at once", async () => {
    const a = await applicant()
    const verificationId = await a.submit()
    await a.admin.review({ verificationId, decision: "approve" })
    await a.admin.withdraw({ verificationId, reason: "misconduct" })
    expect((await deliver(await queuedFor(a.userId))).map((push) => push.body)).toEqual([withdrawnBody])
  })

  it("sends the withdrawal when ops withdraw an older of two approvals", async () => {
    const a = await applicant()
    const [older] = await db.insert(schema.verifications).values({
      userId: a.userId, tier: "professional", provider: "production_history", status: "approved",
      createdAt: new Date(Date.UTC(2020, 0, 1)),
    }).returning({ id: schema.verifications.id })
    await db.insert(schema.verifications).values({
      userId: a.userId, tier: "professional", provider: "cac", providerRef: "RC123456", status: "approved",
    })
    await a.admin.withdraw({ verificationId: older!.id, reason: "misconduct" })
    expect((await deliver(await queuedFor(a.userId))).map((push) => push.body)).toEqual([withdrawnBody])
  })

  it("waits for the final decision when the third mismatch goes to manual review", async () => {
    const a = await applicant()
    for (let attempt = 0; attempt < 3; attempt++) {
      await a.admin.review({ verificationId: await a.submit(), decision: "name_mismatch" })
      expect(await queuedFor(a.userId)).toHaveLength(attempt < 2 ? 1 : 0)
    }
    await a.admin.review({ verificationId: await a.pendingId(), decision: "approve" })
    expect((await deliver(await queuedFor(a.userId))).map((push) => push.body)).toEqual([approvedBody])
  })

  it("drops a rejection once the booker has sent new evidence", async () => {
    const a = await applicant()
    await a.admin.review({ verificationId: await a.submit(), decision: "insufficient_evidence" })
    const jobs = await queuedFor(a.userId)
    expect(jobs).toHaveLength(1)
    await a.submit()
    expect(await deliver(jobs)).toEqual([])
  })

  it("lets the booker turn them off", async () => {
    const a = await applicant()
    const preference = (await a.api.notification.preferences()).find((p) => p.category === "verification")!
    expect(preference).toEqual({ category: "verification", enabled: true, cadence: "immediate", frequencyCap: null })
    await a.api.notification.setPreference({ ...preference, enabled: false })
    await a.admin.review({ verificationId: await a.submit(), decision: "approve" })
    expect(await queuedFor(a.userId)).toEqual([])
  })
})
