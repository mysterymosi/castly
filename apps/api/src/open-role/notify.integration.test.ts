import { randomUUID } from "node:crypto"

import { schema } from "@workspace/db"
import { and, eq } from "drizzle-orm"
import { PgBoss } from "pg-boss"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { db } from "../db.js"
import { recordPush } from "../notification/events.js"
import { deliverPush } from "../notification/expo.js"
import { fanoutPush, pushQueue, type PushJob } from "../notification/fanout.js"
import { createDeliveryQueues } from "../notification/worker.js"
import { publishRoles, talentIn } from "../test/board-fixtures.js"
import { category, city, cleanupDeckFixtures, newUser, tag, world } from "../test/deck-fixtures.js"

const boss = new PgBoss({
  connectionString: process.env.DATABASE_API_URL,
  schema: "castly_jobs",
  createSchema: false,
  schedule: false,
  supervise: false,
})

/** Who was told about the role, by user id. */
async function told(roleId: string) {
  const rows = await db
    .select({ userId: schema.pushNotifications.userId })
    .from(schema.pushNotifications)
    .where(and(eq(schema.pushNotifications.category, "open_role"), eq(schema.pushNotifications.subjectId, roleId)))
  return rows.map((row) => row.userId).sort()
}

/** This user's queued pushes, taken off the queue. */
async function jobsFor(userId: string) {
  const jobs = await boss.fetch<PushJob>(pushQueue, { batchSize: 100 })
  for (const job of jobs) await boss.complete(pushQueue, job.id)
  return jobs.map((job) => job.data).filter((data) => data.userId === userId)
}

describe("new open role notifications", () => {
  beforeAll(async () => {
    await boss.start()
    await createDeliveryQueues(boss)
  })
  afterEach(async () => {
    vi.unstubAllGlobals()
    await cleanupDeckFixtures()
  })
  afterAll(() => boss.stop())

  it("tells each matching talent once, however often the board is read or the role republished", async () => {
    const w = await world()
    const child = await category()
    await db.update(schema.categories).set({ parentId: w.categoryId }).where(eq(schema.categories.id, child))
    const exact = await talentIn(w)
    const inSubcategory = await talentIn(w, { categoryId: child })
    const { api, ids } = await publishRoles(w, [{ name: "Lead" }])
    const roleId = ids[0]!
    const matching = [exact.userId, inSubcategory.userId].sort()
    expect(await told(roleId)).toEqual(matching)

    await exact.api.openRole.browse()
    await exact.api.openRole.browse()
    await api.role.publish({ roleId })
    await api.role.unpublish({ roleId })
    await api.role.publish({ roleId })
    expect(await told(roleId)).toEqual(matching)
  })

  it("tells nobody who would not find the role on their board", async () => {
    const w = await world()
    await talentIn(w, { categoryId: await category() })
    await talentIn(w, { cityId: await city() })
    const draft = await talentIn(w)
    await db.update(schema.talentProfiles).set({ status: "draft", publishedAt: null }).where(eq(schema.talentProfiles.userId, draft.userId))
    const suspended = await talentIn(w)
    await db.update(schema.users).set({ status: "suspended" }).where(eq(schema.users.id, suspended.userId))
    const { userId: bookerId, api, ids } = await publishRoles(w, [
      { name: "Lead" },
      { name: "Wrapped", shootStartsOn: "2026-01-01", shootEndsOn: "2026-01-02" },
    ])
    expect(await told(ids[0]!)).toEqual([])

    const blocker = await talentIn(w)
    await db.insert(schema.blocks).values({ blockerId: blocker.userId, blockedId: bookerId })
    const open = await talentIn(w)
    for (const roleId of ids) await api.role.unpublish({ roleId })
    await api.role.publish({ roleId: ids[0]! })
    await expect(api.role.publish({ roleId: ids[1]! })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" })
    expect(await told(ids[0]!)).toEqual([open.userId])
    expect(await told(ids[1]!), "a finished shoot").toEqual([])
  })

  it("pushes at most one role a day, and nothing once the role has closed", async () => {
    const w = await world()
    const t = await talentIn(w)
    await t.api.notification.registerDevice({ token: `ExpoPushToken[${randomUUID()}]`, platform: "ios" })
    const { api, ids } = await publishRoles(w, [{ name: "Lead sister" }, { name: "Neighbour" }])
    await fanoutPush(db, boss)
    const jobs = await jobsFor(t.userId)
    expect(jobs).toEqual([expect.objectContaining({ category: "open_role", subjectId: ids[0] })])

    const send = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ data: { status: "error" } }))
    vi.stubGlobal("fetch", send)
    await deliverPush(db, boss, jobs[0]!)
    expect(JSON.parse(String(send.mock.calls[0]![1]!.body))).toMatchObject({
      body: "New open role in Lagos: Lead sister",
      data: { category: "open_role", subjectId: ids[0] },
    })

    await api.role.unpublish({ roleId: ids[0]! })
    await deliverPush(db, boss, jobs[0]!)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it("lets a talent turn them off", async () => {
    const w = await world()
    const t = await talentIn(w)
    await t.api.notification.registerDevice({ token: `ExpoPushToken[${randomUUID()}]`, platform: "ios" })
    const preference = (await t.api.notification.preferences()).find((p) => p.category === "open_role")!
    expect(preference).toEqual({ category: "open_role", enabled: true, cadence: "immediate", frequencyCap: 1 })
    await t.api.notification.setPreference({ ...preference, enabled: false })
    await publishRoles(w, [{ name: "Lead" }])
    await fanoutPush(db, boss)
    expect(await jobsFor(t.userId)).toEqual([])
  })

  it("never makes a new interest wait behind a role that went out to many talent", async () => {
    const userId = await newUser(`role-backlog-${tag()}`)
    const interest = randomUUID()
    await db.transaction(async (tx) => {
      for (let i = 0; i < 120; i++) await recordPush(tx, "open_role", randomUUID(), [userId])
      await recordPush(tx, "interest", interest, [userId])
    })
    await fanoutPush(db, boss)
    const [row] = await db.select().from(schema.pushNotifications).where(eq(schema.pushNotifications.subjectId, interest))
    expect(row!.processedAt).not.toBeNull()
  })
})
