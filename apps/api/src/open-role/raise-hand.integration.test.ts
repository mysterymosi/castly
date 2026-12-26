import { schema } from "@workspace/db"
import { and, eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { publishRoles, talentIn } from "../test/board-fixtures.js"
import { category, cleanupDeckFixtures, createdWeightKeys, daysAgo, world } from "../test/deck-fixtures.js"

const everything = { categories: "all", location: "anywhere" } as const
const numbered = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Role ${i + 1}` }))

const stored = (talentId: string) =>
  db.select().from(schema.raisedHands).where(eq(schema.raisedHands.talentId, talentId))

describe("raising a hand on an open role", () => {
  afterEach(cleanupDeckFixtures)

  it("records the hand, shows it on the board and counts it", async () => {
    const w = await world()
    const { ids } = await publishRoles(w, numbered(2))
    const t = await talentIn(w)
    expect((await t.api.openRole.browse()).raises).toEqual({ cap: 5, left: 5, nextAt: null })

    await expect(t.api.openRole.raiseHand({ roleId: ids[0]! })).resolves.toEqual({
      raises: { cap: 5, left: 4, nextAt: null },
    })

    const board = await t.api.openRole.browse()
    expect(board.raises.left).toBe(4)
    expect(board.roles.map((r) => [r.id, r.hand])).toEqual([
      [ids[1], "available"],
      [ids[0], "raised"],
    ])
  })

  it("refuses the sixth hand in a week, and frees one up seven days after it was raised", async () => {
    const w = await world()
    const { ids } = await publishRoles(w, numbered(7))
    const t = await talentIn(w)
    for (const roleId of ids.slice(0, 5)) await t.api.openRole.raiseHand({ roleId })

    await expect(t.api.openRole.raiseHand({ roleId: ids[5]! })).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" })
    const { raises } = await t.api.openRole.browse()
    expect(raises).toEqual({ cap: 5, left: 0, nextAt: expect.any(String) })
    const wait = new Date(raises.nextAt!).getTime() - Date.now()
    expect(wait / 86_400_000).toBeCloseTo(7, 1)

    await db
      .update(schema.raisedHands)
      .set({ createdAt: daysAgo(8) })
      .where(and(eq(schema.raisedHands.talentId, t.userId), eq(schema.raisedHands.roleId, ids[0]!)))
    await t.api.openRole.raiseHand({ roleId: ids[5]! })
    await expect(t.api.openRole.raiseHand({ roleId: ids[6]! })).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" })
  })

  it("holds the cap when hands are raised at the same moment", async () => {
    const w = await world()
    const { ids } = await publishRoles(w, numbered(8))
    const t = await talentIn(w)
    const results = await Promise.allSettled(ids.map((roleId) => t.api.openRole.raiseHand({ roleId })))
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5)
    expect(await stored(t.userId)).toHaveLength(5)
  })

  it("refuses a second hand on the same role, without spending another", async () => {
    const w = await world()
    const { ids } = await publishRoles(w, numbered(1))
    const t = await talentIn(w)
    await t.api.openRole.raiseHand({ roleId: ids[0]! })
    await expect(t.api.openRole.raiseHand({ roleId: ids[0]! })).rejects.toMatchObject({ code: "CONFLICT" })
    expect((await t.api.openRole.browse()).raises.left).toBe(4)
  })

  it("uses the cap ops have set", async () => {
    const w = await world()
    const { ids } = await publishRoles(w, numbered(2))
    const t = await talentIn(w)
    const [existing] = await db.select().from(schema.rankingWeights).where(eq(schema.rankingWeights.key, "raise_weekly_cap"))
    expect(existing, "this test sets the cap itself").toBeUndefined()
    createdWeightKeys.push("raise_weekly_cap")
    await db.insert(schema.rankingWeights).values({ key: "raise_weekly_cap", value: "1" })
    await t.api.openRole.raiseHand({ roleId: ids[0]! })
    await expect(t.api.openRole.raiseHand({ roleId: ids[1]! })).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" })
  })

  it("starts no chat, match or interest for either side", async () => {
    const w = await world()
    const b = await publishRoles(w, numbered(1))
    const t = await talentIn(w)
    await t.api.openRole.raiseHand({ roleId: b.ids[0]! })
    for (const view of ["matches", "chats"] as const) {
      expect((await b.api.match.list({ mode: "booker", view })).items).toEqual([])
      expect((await t.api.match.list({ mode: "talent", view })).items).toEqual([])
    }
    expect((await t.api.interest.listIncoming()).interests).toEqual([])
    const pushes = await db.select().from(schema.pushNotifications).where(eq(schema.pushNotifications.userId, b.userId))
    expect(pushes).toEqual([])
  })

  it("refuses a role outside the talent's categories, which its deck would never show them in", async () => {
    const w = await world()
    const { ids } = await publishRoles(w, [{ name: "Gaffer", categoryId: await category() }])
    const t = await talentIn(w)
    expect((await t.api.openRole.browse(everything)).roles[0]).toMatchObject({ id: ids[0], hand: "other_category" })
    await expect(t.api.openRole.raiseHand({ roleId: ids[0]! })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" })
  })

  it("needs a live portfolio", async () => {
    const w = await world()
    const { ids } = await publishRoles(w, numbered(1))
    const t = await talentIn(w)
    await db
      .update(schema.talentProfiles)
      .set({ status: "draft", publishedAt: null })
      .where(eq(schema.talentProfiles.userId, t.userId))
    await expect(t.api.openRole.raiseHand({ roleId: ids[0]! })).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: expect.stringContaining("portfolio"),
    })
  })

  it("refuses a role that is not on this talent's board", async () => {
    const w = await world()
    const b = await publishRoles(w, [
      { name: "Withdrawn" },
      { name: "Wrapped", shootStartsOn: "2020-01-01" },
      { name: "Open" },
    ])
    await b.api.role.unpublish({ roleId: b.ids[0]! })
    const t = await talentIn(w)
    const blocked = await talentIn(w)
    await db.insert(schema.blocks).values({ blockerId: b.userId, blockedId: blocked.userId })

    await expect(t.api.openRole.raiseHand({ roleId: b.ids[0]! })).rejects.toMatchObject({ code: "NOT_FOUND" })
    await expect(t.api.openRole.raiseHand({ roleId: b.ids[1]! })).rejects.toMatchObject({ code: "NOT_FOUND" })
    await expect(blocked.api.openRole.raiseHand({ roleId: b.ids[2]! })).rejects.toMatchObject({ code: "NOT_FOUND" })
    await expect(b.api.openRole.raiseHand({ roleId: b.ids[2]! })).rejects.toMatchObject({ code: "FORBIDDEN" })
  })
})
