import { schema } from "@workspace/db"
import { eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { talentIn } from "../test/board-fixtures.js"
import { booker, caller, cleanupDeckFixtures, daysAgo, newUser, tag, world, type Caller } from "../test/deck-fixtures.js"

/** Active casting directors and "other" bookers. Compared before and after: the database may hold real ones. */
async function counts(api: Caller) {
  const { verticals } = await api.openRole.whosHiring()
  const of = (vertical: string) => verticals.find((v) => v.vertical === vertical)?.active ?? 0
  return { casting: of("casting_director"), other: of("other") }
}

const openedDeck = (bookerId: string, startedAt = new Date()) =>
  db.insert(schema.deckSessions).values({ bookerId, seed: 1, startedAt })

describe("who's hiring", () => {
  afterEach(cleanupDeckFixtures)

  it("counts each booker who opened a deck this week once, under their vertical", async () => {
    const w = await world()
    const t = await talentIn(w)
    const before = await counts(t.api)
    const a = await booker(w, `hiring-${tag()}`)
    const b = await booker(w, `hiring-${tag()}`)
    const c = await booker(w, `hiring-${tag()}`, "other")
    expect(await counts(t.api), "a booker who has not opened a deck").toEqual(before)

    await a.api.deck.start({ filters: w.filters })
    await a.api.deck.start({ filters: w.filters })
    await openedDeck(b.userId, daysAgo(6))
    await openedDeck(c.userId)
    expect(await counts(t.api)).toEqual({ casting: before.casting + 2, other: before.other + 1 })

    await db
      .update(schema.deckSessions)
      .set({ startedAt: daysAgo(8) })
      .where(eq(schema.deckSessions.bookerId, b.userId))
    expect((await counts(t.api)).casting).toBe(before.casting + 1)
  })

  it("leaves out unapproved and suspended bookers, and the talent themselves", async () => {
    const w = await world()
    const t = await talentIn(w)
    const before = await counts(t.api)

    const lapsed = await booker(w, `hiring-lapsed-${tag()}`)
    await openedDeck(lapsed.userId)
    await db.update(schema.verifications).set({ expiresAt: daysAgo(1) }).where(eq(schema.verifications.userId, lapsed.userId))
    const suspended = await booker(w, `hiring-suspended-${tag()}`)
    await openedDeck(suspended.userId)
    await db.update(schema.users).set({ status: "suspended" }).where(eq(schema.users.id, suspended.userId))
    expect(await counts(t.api)).toEqual(before)

    const both = await booker(w, `hiring-both-${tag()}`)
    await both.api.auth.enableMode({ mode: "talent" })
    await openedDeck(both.userId)
    expect(await counts(both.api), "their own activity").toEqual(before)
    expect((await counts(t.api)).casting).toBe(before.casting + 1)
  })

  it("returns totals only, largest first with other last: nothing that names a booker", async () => {
    const w = await world()
    const t = await talentIn(w)
    for (const vertical of ["casting_director", "other", "other"] as const) {
      await openedDeck((await booker(w, `hiring-${tag()}`, vertical)).userId)
    }
    const result = await t.api.openRole.whosHiring()
    expect(Object.keys(result)).toEqual(["verticals"])
    for (const row of result.verticals) {
      expect(Object.keys(row).sort()).toEqual(["active", "vertical"])
      expect(row.active).toBeGreaterThan(0)
    }
    expect(result.verticals.at(-1)!.vertical).toBe("other")
    const named = result.verticals.slice(0, -1).map((row) => row.active)
    expect(named).toEqual([...named].sort((x, y) => y - x))
  })

  it("is for talent only", async () => {
    const w = await world()
    const b = await booker(w, `hiring-booker-${tag()}`)
    await expect(b.api.openRole.whosHiring()).rejects.toMatchObject({ code: "FORBIDDEN" })
    await expect(caller(await newUser(`hiring-none-${tag()}`)).openRole.whosHiring()).rejects.toMatchObject({ code: "FORBIDDEN" })
  })
})
