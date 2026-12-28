import { schema } from "@workspace/db"
import { eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { publishRoles, talentIn } from "../test/board-fixtures.js"
import { caller, category, city, cleanupDeckFixtures, newUser, world, type Caller } from "../test/deck-fixtures.js"

const everything = { categories: "all", location: "anywhere" } as const

async function names(api: Caller, input?: Parameters<Caller["openRole"]["browse"]>[0]) {
  return (await api.openRole.browse(input)).roles.map((r) => r.name)
}

describe("browsing the open-roles board", () => {
  afterEach(cleanupDeckFixtures)

  it("does not show a Lagos actor an Abuja gaffer role unless they widen both filters", async () => {
    const w = await world()
    const [abuja, gaffers] = [await city(), await category()]
    await publishRoles(w, [
      { name: "Lagos actor" },
      { name: "Abuja actor", cityId: abuja },
      { name: "Lagos gaffer", categoryId: gaffers },
      { name: "Abuja gaffer", cityId: abuja, categoryId: gaffers },
    ])
    const { api } = await talentIn(w)

    expect(await names(api)).toEqual(["Lagos actor"])
    expect(await names(api, { location: "anywhere" })).toEqual(["Abuja actor", "Lagos actor"])
    expect(await names(api, { categories: "all" })).toEqual(["Lagos gaffer", "Lagos actor"])
    expect((await names(api, everything)).slice(0, 4)).toEqual([
      "Abuja gaffer",
      "Lagos gaffer",
      "Abuja actor",
      "Lagos actor",
    ])
  })

  it("says what the default filters are", async () => {
    const w = await world()
    const { api } = await talentIn(w)
    expect((await api.openRole.browse()).mine).toEqual({ categories: ["Actors"], city: "Lagos" })
  })

  it("does not filter on a city or categories the talent has not set", async () => {
    const w = await world()
    await publishRoles(w, [{ name: "Anyone" }])
    const api = caller(await newUser("browse-new"))
    await api.auth.enableMode({ mode: "talent" })

    const board = await api.openRole.browse()
    expect(board.mine).toEqual({ categories: [], city: null })
    expect(board.roles.map((r) => r.name)).toContain("Anyone")
  })

  it("shows a subcategory's talent the parent category's roles, but not the reverse", async () => {
    const w = await world()
    const voice = await category()
    await db.update(schema.categories).set({ parentId: w.categoryId }).where(eq(schema.categories.id, voice))
    await publishRoles(w, [{ name: "Any actor" }, { name: "Voice actor", categoryId: voice }])

    expect(await names((await talentIn(w, { categoryId: voice })).api)).toEqual(["Voice actor", "Any actor"])
    expect(await names((await talentIn(w)).api)).toEqual(["Any actor"])
  })

  it("leaves out the caller's own roles", async () => {
    const w = await world()
    const b = await publishRoles(w, [{ name: "My own role" }])
    await b.api.auth.enableMode({ mode: "talent" })
    expect(await names(b.api, everything)).not.toContain("My own role")
  })

  it("hides roles between a talent and a booker when either has blocked the other", async () => {
    const w = await world()
    const b = await publishRoles(w, [{ name: "Blocked" }])
    const blocker = await talentIn(w)
    const blocked = await talentIn(w)
    await db.insert(schema.blocks).values([
      { blockerId: blocker.userId, blockedId: b.userId },
      { blockerId: b.userId, blockedId: blocked.userId },
    ])
    expect(await names(blocker.api)).toEqual([])
    expect(await names(blocked.api)).toEqual([])
    expect(await names((await talentIn(w)).api)).toEqual(["Blocked"])
  })

  it("hides a role once its shoot is over", async () => {
    const w = await world()
    await publishRoles(w, [
      { name: "Wrapped", shootStartsOn: "2020-01-01", shootEndsOn: "2020-01-02" },
      { name: "Wrapped, one day", shootStartsOn: "2020-01-01" },
      { name: "Still shooting", shootStartsOn: "2020-01-01", shootEndsOn: "2099-01-01" },
      { name: "No dates" },
    ])
    expect(await names((await talentIn(w)).api)).toEqual(["No dates", "Still shooting"])
  })

  it("pages through every role once, including two published at the same moment", async () => {
    const w = await world()
    const { ids } = await publishRoles(w, [{ name: "One" }, { name: "Two" }, { name: "Three" }])
    await db
      .update(schema.roles)
      .set({ publishedAt: new Date(Date.UTC(2090, 0, 2)) })
      .where(eq(schema.roles.id, ids[2]!))
    const { api } = await talentIn(w)

    const seen: string[] = []
    let cursor: Awaited<ReturnType<Caller["openRole"]["browse"]>>["nextCursor"] = null
    for (let page = 0; page < 4; page++) {
      const result = await api.openRole.browse({ limit: 1, ...(cursor ? { cursor } : {}) })
      seen.push(...result.roles.map((r) => r.id))
      cursor = result.nextCursor
      if (!cursor) break
    }
    expect(cursor).toBeNull()
    expect(seen).toHaveLength(3)
    expect(new Set(seen)).toEqual(new Set(ids))
  })
})
