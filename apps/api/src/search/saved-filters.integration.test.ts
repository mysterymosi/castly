import { schema } from "@workspace/db"
import { eq, inArray } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { booker, cleanupDeckFixtures, createdLanguageIds, liveTalent, queuedIds, role, seededUserIds, tag, world } from "../test/deck-fixtures.js"

describe("search.savedFilters", () => {
  afterEach(async () => {
    await db.delete(schema.sensitiveFilterAudit).where(inArray(schema.sensitiveFilterAudit.bookerId, seededUserIds))
    await cleanupDeckFixtures()
  })

  it("saves Lagos actresses 20s Yoruba and applies it to a role in a new project", async () => {
    const w = await world()
    const matching = await liveTalent(w, "yoruba-actress")
    const older = await liveTalent(w, "older-yoruba-actress")
    const [yoruba] = await db.insert(schema.languages).values({ name: "Yoruba", slug: `yoruba-${tag()}` }).returning()
    createdLanguageIds.push(yoruba!.id)
    const definitions = await db.select().from(schema.attributeDefinitions)
      .where(inArray(schema.attributeDefinitions.key, ["playing_age_min", "playing_age_max", "gender"]))
    const key = (name: string) => definitions.find((item) => item.key === name)!.id
    for (const [talentId, min, max] of [[matching, 23, 29], [older, 40, 49]] as const) {
      await db.insert(schema.talentLanguages).values({ talentId, languageId: yoruba!.id, fluency: "fluent" })
      await db.insert(schema.talentAttributes).values([
        { talentId, definitionId: key("playing_age_min"), valueNum: String(min) },
        { talentId, definitionId: key("playing_age_max"), valueNum: String(max) },
        { talentId, definitionId: key("gender"), valueText: "female", isVisible: true },
      ])
    }

    const { api, userId } = await booker(w, "saved-filters-owner")
    const firstRole = await role(userId, { categoryId: w.categoryId, brief: "Female lead in a Lagos drama" })
    const filters = {
      ...w.filters,
      cityIds: [w.cityId],
      languageIds: [yoruba!.id],
      attributes: { playing_age_min: { max: 29 }, playing_age_max: { min: 20 }, gender: { anyOf: ["female"] } },
    }
    const saved = await api.search.savedFilters.create({ roleId: firstRole, name: " Lagos actresses 20s Yoruba ", filters })
    expect(saved).toEqual({ id: expect.any(String), name: "Lagos actresses 20s Yoruba", filters })
    expect(await db.select().from(schema.sensitiveFilterAudit).where(eq(schema.sensitiveFilterAudit.bookerId, userId))).toEqual([])
    // The first project no longer exists when the set is loaded for a different project.
    const [previous] = await db.select({ projectId: schema.roles.projectId }).from(schema.roles).where(eq(schema.roles.id, firstRole))
    await db.delete(schema.projects).where(eq(schema.projects.id, previous!.projectId))
    const nextRole = await role(userId, { categoryId: w.categoryId, brief: "Female lead in a new production" })
    const unbriefed = await role(userId, { categoryId: w.categoryId })
    const [loaded] = await api.search.savedFilters.list()
    expect(loaded).toEqual(saved)
    expect(await api.search.count({ roleId: nextRole, filters: loaded!.filters! })).toEqual({ count: 1 })
    const deck = await api.deck.start({ roleId: nextRole, filters: loaded!.filters! })
    expect(await queuedIds(deck.sessionId)).toEqual([matching])
    expect(await db.select().from(schema.sensitiveFilterAudit).where(eq(schema.sensitiveFilterAudit.bookerId, userId)))
      .toEqual(expect.arrayContaining([expect.objectContaining({ roleId: nextRole, source: "deck.start" })]))
    await expect(api.deck.start({ roleId: unbriefed, filters: loaded!.filters! })).rejects.toMatchObject({ code: "BAD_REQUEST" })
  })

  it("renames, replaces and deletes an owned filter set and hides it from other bookers", async () => {
    const w = await world()
    const { api } = await booker(w, "saved-filters-edit")
    const other = await booker(w, "saved-filters-other")
    const saved = api.search.savedFilters
    await expect(saved.create({ name: " ", filters: w.filters })).rejects.toMatchObject({ code: "BAD_REQUEST" })
    await expect(saved.create({ name: "No brief", filters: { attributes: { gender: { anyOf: ["female"] } } } }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" })
    const { id } = await saved.create({ name: "Actors", filters: w.filters })

    expect(await other.api.search.savedFilters.list()).toEqual([])
    await expect(other.api.search.savedFilters.update({ id, name: "Other" })).rejects.toMatchObject({ code: "NOT_FOUND" })
    await expect(other.api.search.savedFilters.delete({ id })).rejects.toMatchObject({ code: "NOT_FOUND" })
    await expect(saved.update({ id })).rejects.toMatchObject({ code: "BAD_REQUEST" })
    expect(await saved.update({ id, name: "On-camera" })).toEqual({ id, name: "On-camera", filters: w.filters })
    const replacement = { ...w.filters, cityIds: [w.cityId] }
    expect(await saved.update({ id, filters: replacement })).toEqual({ id, name: "On-camera", filters: replacement })
    expect(await saved.list()).toEqual([{ id, name: "On-camera", filters: replacement }])
    expect(await saved.delete({ id })).toEqual({ ok: true })
    expect(await saved.list()).toEqual([])
  })

  it("keeps names unique per booker, ignoring case, and caps how many a booker keeps", async () => {
    const w = await world()
    const { api, userId } = await booker(w, "saved-filters-names")
    const other = await booker(w, "saved-filters-names-other")
    const saved = api.search.savedFilters
    const { id } = await saved.create({ name: "Actors", filters: w.filters })
    await expect(saved.create({ name: "actors", filters: w.filters })).rejects.toMatchObject({ code: "CONFLICT" })
    // Another booker can use the name, and a set can change the case of its own name.
    await other.api.search.savedFilters.create({ name: "Actors", filters: w.filters })
    expect(await saved.update({ id, name: "ACTORS" })).toMatchObject({ id, name: "ACTORS" })
    const second = await saved.create({ name: "Crew", filters: w.filters })
    await expect(saved.update({ id: second.id, name: "actors" })).rejects.toMatchObject({ code: "CONFLICT" })

    await db.insert(schema.savedFilters).values(Array.from({ length: 48 }, (_, i) => ({
      bookerId: userId, name: `Set ${i}`, filters: {},
    })))
    await expect(saved.create({ name: "One too many", filters: w.filters }))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" })
  })

  it("saves when the role is gone, but still needs a briefed role for sensitive keys", async () => {
    const w = await world()
    const { api } = await booker(w, "saved-filters-missing-role")
    const gone = "00000000-0000-4000-8000-000000000000"
    const saved = await api.search.savedFilters.create({ roleId: gone, name: "Actors", filters: w.filters })
    expect(saved.filters).toEqual(w.filters)
    await expect(api.search.savedFilters.create({
      roleId: gone, name: "Women", filters: { ...w.filters, attributes: { gender: { anyOf: ["female"] } } },
    })).rejects.toMatchObject({ code: "BAD_REQUEST" })
    expect(await api.search.savedFilters.update({ id: saved.id, roleId: gone, filters: { ...w.filters, cityIds: [w.cityId] } }))
      .toMatchObject({ filters: { cityIds: [w.cityId] } })
  })

  it("replacing keeps stored attributes the booker couldn't edit for this role", async () => {
    const w = await world()
    const { api, userId } = await booker(w, "saved-filters-keep")
    const briefed = await role(userId, { categoryId: w.categoryId, brief: "Female lead in a Lagos drama" })
    const unbriefed = await role(userId, { categoryId: w.categoryId })
    const gender = { gender: { anyOf: ["female"] } }
    const height = { height_cm: { min: 160 } }
    const { id } = await api.search.savedFilters.create({
      roleId: briefed, name: "Women", filters: { ...w.filters, attributes: { ...gender, ...height } },
    })
    // Loaded into an unbriefed role, gender is skipped; the booker changes the city and replaces.
    const edited = { ...w.filters, cityIds: [w.cityId], attributes: height }
    const replaced = await api.search.savedFilters.update({
      id, roleId: unbriefed, filters: edited, keepAttributes: ["gender", "hair"],
    })
    expect(replaced.filters).toEqual({ ...edited, attributes: { ...height, ...gender } })
    // Without asking to keep it, a key the booker dropped is gone.
    const dropped = await api.search.savedFilters.update({ id, roleId: unbriefed, filters: edited })
    expect(dropped.filters).toEqual(edited)
    // Sending a sensitive key itself still needs the brief: keeping only carries stored values.
    await expect(api.search.savedFilters.update({
      id, roleId: unbriefed, filters: { ...edited, attributes: { ...height, ...gender } },
    })).rejects.toMatchObject({ code: "BAD_REQUEST" })
  })

  it("keeps stored keywords when a client that predates them replaces a set", async () => {
    const w = await world()
    const { api } = await booker(w, "saved-filters-keywords")
    const saved = api.search.savedFilters
    const { id } = await saved.create({ name: "Lufodo alumni", filters: { ...w.filters, query: "Lufodo" } })
    const replacement = { ...w.filters, cityIds: [w.cityId] }

    // An older build has no `query` in its filter schema and doesn't send replacesQuery.
    expect((await saved.update({ id, filters: replacement })).filters).toEqual({ ...replacement, query: "Lufodo" })
    expect((await saved.update({ id, filters: { ...replacement, query: "Stagehouse" } })).filters?.query).toBe("Stagehouse")
    // Today's clients manage keywords, so leaving them out clears them.
    expect((await saved.update({ id, filters: replacement, replacesQuery: true })).filters).toEqual(replacement)
    await expect(saved.create({ name: "Complexion", filters: { ...w.filters, query: "fair complexion" } }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" })
  })

  it("lists a set saved under an older filter schema without hiding the others", async () => {
    const w = await world()
    const { api, userId } = await booker(w, "saved-filters-outdated")
    const current = await api.search.savedFilters.create({ name: "Current", filters: w.filters })
    const [outdated] = await db.insert(schema.savedFilters)
      .values({ bookerId: userId, name: "Old", filters: { retiredFilter: true } })
      .returning({ id: schema.savedFilters.id })
    expect(await api.search.savedFilters.list()).toEqual([
      current, { id: outdated!.id, name: "Old", filters: null },
    ])
    expect(await api.search.savedFilters.update({ id: outdated!.id, name: "Older" }))
      .toEqual({ id: outdated!.id, name: "Older", filters: null })
    expect(await api.search.savedFilters.update({ id: outdated!.id, filters: w.filters }))
      .toEqual({ id: outdated!.id, name: "Older", filters: w.filters })
  })
})
