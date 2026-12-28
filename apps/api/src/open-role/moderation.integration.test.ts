import { schema } from "@workspace/db"
import { eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { publishRoles, talentIn } from "../test/board-fixtures.js"
import { caller, cleanupDeckFixtures, newUser, world } from "../test/deck-fixtures.js"

async function adminApi() {
  const userId = await newUser("moderation-admin")
  await db.insert(schema.userModes).values({ userId, mode: "admin" })
  return caller(userId).admin.openRoles
}

/** Sets when a role was last changed, so order doesn't depend on how fast the test runs. */
async function changedAt(roleId: string, updatedAt: Date) {
  await db.update(schema.roles).set({ updatedAt }).where(eq(schema.roles.id, roleId))
}

describe("open-role moderation", () => {
  afterEach(cleanupDeckFixtures)

  it("lists published briefs with who posted them, and no drafts", async () => {
    const w = await world()
    const b = await publishRoles(w, [{ name: "Listed" }, { name: "Withdrawn" }])
    await b.api.role.unpublish({ roleId: b.ids[1]! })
    const { entries } = await (await adminApi()).list({ view: "published" })
    expect(entries.find((e) => e.id === b.ids[0])).toMatchObject({
      name: "Listed",
      brief: "A written brief.",
      categoryName: "Actors",
      cityName: "Lagos",
      booker: { id: b.userId, verified: true },
      visible: true,
      removal: null,
    })
    expect(entries.some((e) => e.id === b.ids[1])).toBe(false)
  })

  it("brings a role back to the top when its brief is edited after publishing", async () => {
    const w = await world()
    const b = await publishRoles(w, [{ name: "Older" }, { name: "Newer" }])
    const [older, newer] = b.ids as [string, string]
    await changedAt(older, new Date(Date.UTC(2091, 0, 1)))
    await changedAt(newer, new Date(Date.UTC(2091, 0, 2)))
    await db.update(schema.roles).set({ publishedAt: new Date(Date.UTC(2091, 0, 2)) }).where(eq(schema.roles.id, newer))
    const admin = await adminApi()
    const ours = async () =>
      (await admin.list({ view: "published" })).entries.filter((e) => b.ids.includes(e.id)).map((e) => [e.id, e.editedSincePublish])
    // Published in 2090 by the fixture, changed in 2091.
    expect(await ours()).toEqual([[newer, false], [older, true]])
    await changedAt(older, new Date(Date.UTC(2091, 0, 3)))
    expect(await ours()).toEqual([[older, true], [newer, false]])
  })

  it("marks a published role talent can't currently see", async () => {
    const w = await world()
    const b = await publishRoles(w, [{ name: "Finished", shootStartsOn: "2020-01-01" }, { name: "Open" }])
    const admin = await adminApi()
    const visible = async () => {
      const { entries } = await admin.list({ view: "published" })
      return b.ids.map((id) => entries.find((e) => e.id === id)?.visible)
    }
    expect(await visible()).toEqual([false, true])
    await db.update(schema.users).set({ status: "suspended" }).where(eq(schema.users.id, b.userId))
    expect(await visible()).toEqual([false, false])
  })

  it("takes a role down for asking for private details, and keeps the project", async () => {
    const w = await world()
    const b = await publishRoles(w, [{ name: "Must be unmarried" }])
    const roleId = b.ids[0]!
    const talent = await talentIn(w)
    const admin = await adminApi()
    await admin.unpublish({ roleId, reason: "prohibited_question" })

    expect((await talent.api.openRole.browse()).roles.some((r) => r.id === roleId)).toBe(false)
    expect((await admin.list({ view: "published" })).entries.some((e) => e.id === roleId)).toBe(false)
    expect((await admin.list({ view: "removed" })).entries.find((e) => e.id === roleId)).toMatchObject({
      visible: false,
      removal: { reason: "prohibited_question", removedAt: expect.any(String) },
    })
    const { projects: [project] } = await b.api.project.list()
    expect((await b.api.project.get({ projectId: project!.id })).roles[0]).toMatchObject({
      id: roleId,
      boardRemoval: "prohibited_question",
    })
  })

  it("lifts a removal without publishing the role, so the booker can", async () => {
    const w = await world()
    const b = await publishRoles(w, [{ name: "Mistake" }])
    const roleId = b.ids[0]!
    const talent = await talentIn(w)
    const onBoard = async () => (await talent.api.openRole.browse()).roles.some((r) => r.id === roleId)
    const admin = await adminApi()
    await expect(admin.restore({ roleId })).rejects.toMatchObject({ code: "CONFLICT" })
    await admin.unpublish({ roleId, reason: "policy_breach" })
    await expect(b.api.role.publish({ roleId })).rejects.toMatchObject({ code: "FORBIDDEN" })

    await expect(admin.restore({ roleId })).resolves.toEqual({ ok: true })
    expect(await onBoard()).toBe(false)
    expect((await admin.list({ view: "removed" })).entries.some((e) => e.id === roleId)).toBe(false)
    await b.api.role.publish({ roleId })
    expect(await onBoard()).toBe(true)
  })

  it("is for admins only", async () => {
    const b = await publishRoles(await world(), [{ name: "Private" }])
    await expect(b.api.admin.openRoles.list({ view: "published" })).rejects.toMatchObject({ code: "FORBIDDEN" })
    await expect(b.api.admin.openRoles.restore({ roleId: b.ids[0]! })).rejects.toMatchObject({ code: "FORBIDDEN" })
  })
})
