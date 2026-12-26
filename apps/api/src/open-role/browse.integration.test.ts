import { schema } from "@workspace/db"
import { eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import {
  booker,
  caller,
  category,
  city,
  cleanupDeckFixtures,
  liveTalent,
  newUser,
  tag,
  world,
  type Caller,
  type World,
} from "../test/deck-fixtures.js"

const everything = { categories: "all", location: "anywhere" } as const

/** Publishes a role per entry, oldest first, all from one verified booker. */
async function publish(w: World, roles: { name: string; categoryId?: string; cityId?: string }[]) {
  const b = await booker(w, "browse-booker")
  const project = await b.api.project.create({ name: "Film" })
  const ids: string[] = []
  for (const [i, { name, categoryId = w.categoryId, cityId = w.cityId }] of roles.entries()) {
    const { roles: all } = await b.api.role.create({
      projectId: project.id,
      name,
      brief: "A written brief.",
      categoryId,
      cityId,
      shootStartsOn: null,
      shootEndsOn: null,
      rateMin: null,
      rateMax: null,
    })
    const id = all.find((r) => r.name === name)!.id
    await b.api.role.publish({ roleId: id })
    // The far future keeps these at the top of a database that holds other roles.
    await db
      .update(schema.roles)
      .set({ publishedAt: new Date(Date.UTC(2090, 0, 1 + i)) })
      .where(eq(schema.roles.id, id))
    ids.push(id)
  }
  return { ...b, ids }
}

async function talentIn(w: World, where?: { cityId?: string; categoryId?: string }) {
  const userId = await liveTalent(w, `browse-talent-${tag()}`, where)
  const api = caller(userId)
  await api.auth.enableMode({ mode: "talent" })
  return { userId, api }
}

async function names(api: Caller, input?: Parameters<Caller["openRole"]["browse"]>[0]) {
  return (await api.openRole.browse(input)).roles.map((r) => r.name)
}

describe("browsing the open-roles board", () => {
  afterEach(cleanupDeckFixtures)

  it("does not show a Lagos actor an Abuja gaffer role unless they widen both filters", async () => {
    const w = await world()
    const [abuja, gaffers] = [await city(), await category()]
    await publish(w, [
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
    await publish(w, [{ name: "Anyone" }])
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
    await publish(w, [{ name: "Any actor" }, { name: "Voice actor", categoryId: voice }])

    expect(await names((await talentIn(w, { categoryId: voice })).api)).toEqual(["Voice actor", "Any actor"])
    expect(await names((await talentIn(w)).api)).toEqual(["Any actor"])
  })

  it("leaves out the caller's own roles", async () => {
    const w = await world()
    const b = await publish(w, [{ name: "My own role" }])
    await b.api.auth.enableMode({ mode: "talent" })
    expect(await names(b.api, everything)).not.toContain("My own role")
  })

  it("hides roles between a talent and a booker when either has blocked the other", async () => {
    const w = await world()
    const b = await publish(w, [{ name: "Blocked" }])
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

  it("pages through every role once, including two published at the same moment", async () => {
    const w = await world()
    const { ids } = await publish(w, [{ name: "One" }, { name: "Two" }, { name: "Three" }])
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
