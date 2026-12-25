import { schema } from "@workspace/db"
import { and, eq, inArray } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import {
  booker,
  caller,
  category,
  city,
  cleanupDeckFixtures,
  createdAttributeKeys,
  createdLanguageIds,
  createdWeightKeys,
  daysAgo,
  liveTalent,
  newUser,
  queue,
  queuedIds,
  role,
  tag,
  world,
} from "../test/deck-fixtures.js"
import { clearRankingWeightsCache } from "./ranking-weights.js"
import { startDeck } from "./session.js"

type SearchPage = { results: { talentId: string; rateOnRequest: boolean }[] }
/** A search page's talent, in the order returned. */
const ids = (page: SearchPage) => page.results.map((row) => row.talentId)
/** Each talent on a search page and whether its rate is on request, ignoring order. */
const onRequestById = (page: SearchPage) => new Map(page.results.map((row) => [row.talentId, row.rateOnRequest]))

describe("deck.start", () => {
  afterEach(cleanupDeckFixtures)

  it("counts draft filters independently and applies the same travel and availability rules to a deck", async () => {
    const w = await world()
    const nearby = await city()
    const distant = await city()
    for (const [id, longitude] of [[w.cityId, 3.4], [nearby, 3.5], [distant, 7.5]] as const) {
      await db.update(schema.cities).set({ latitude: 6.45, longitude }).where(eq(schema.cities.id, id))
    }
    const match = await liveTalent(w, "filter-nearby", { cityId: nearby })
    const far = await liveTalent(w, "filter-distant", { cityId: distant })
    const booked = await liveTalent(w, "filter-booked", { cityId: nearby })
    await db.update(schema.talentProfiles).set({ willingToTravel: true })
      .where(inArray(schema.talentProfiles.userId, [match, far, booked]))
    const month = "2030-07"
    await db.insert(schema.talentAvailability).values([
      { talentId: match, month, status: "partial" },
      { talentId: booked, month, status: "booked" },
    ])
    const { api, userId } = await booker(w, "draft-filter-count")
    const otherCategory = await category()
    const options = await api.search.filterOptions()
    expect(options.cities).toContainEqual(expect.objectContaining({ id: w.cityId, supportsRadius: true }))
    expect(await api.search.count({ filters: w.filters })).toEqual({ count: 3 })
    expect(await api.search.count({ filters: { categoryIds: [otherCategory] } })).toEqual({ count: 0 })

    const nearbyOnly = { ...w.filters, radius: { cityId: w.cityId, km: 25 }, availabilityMonths: [month] }
    expect(await api.search.count({ filters: nearbyOnly })).toEqual({ count: 1 })
    // With a location, travel widens it: the distant talent who travels is added.
    const input = { ...nearbyOnly, willingToTravel: true as const }
    expect(await api.search.count({ filters: input })).toEqual({ count: 2 })
    expect(await db.select().from(schema.deckSessions).where(eq(schema.deckSessions.bookerId, userId))).toEqual([])
    const session = await api.deck.start({ filters: input })
    expect((await queuedIds(session.sessionId)).sort()).toEqual([match, far].sort())

    await db.delete(schema.talentAvailability).where(eq(schema.talentAvailability.talentId, booked))
    expect(await api.search.count({ filters: input })).toEqual({ count: 3 })
    // A local talent who doesn't travel stays in: they are already in the area.
    await db.update(schema.talentProfiles).set({ willingToTravel: false }).where(eq(schema.talentProfiles.userId, booked))
    expect(await api.search.count({ filters: input })).toEqual({ count: 3 })
    // Without a location, travel narrows the pool to those who travel.
    expect(await api.search.count({ filters: { ...w.filters, willingToTravel: true } })).toEqual({ count: 2 })

    // A talent tied to a deactivated city no longer matches a radius search.
    await db.update(schema.cities).set({ active: false }).where(eq(schema.cities.id, nearby))
    expect(await api.search.count({ filters: { ...w.filters, radius: { cityId: w.cityId, km: 25 } } }))
      .toEqual({ count: 0 })
    await db.update(schema.cities).set({ active: true }).where(eq(schema.cities.id, nearby))

    await db.insert(schema.verifications).values({
      userId: match, tier: "id", provider: "smile_id", status: "approved", providerRef: "test-id-check",
    })
    expect(await api.search.count({ filters: { ...input, idVerified: true } })).toEqual({ count: 1 })
    await db.update(schema.verifications).set({ expiresAt: daysAgo(1) }).where(eq(schema.verifications.userId, match))
    expect(await api.search.count({ filters: { ...input, idVerified: true } })).toEqual({ count: 0 })

    // Attributes say which categories they describe, so the panel can hide the rest.
    const height = options.attributes.find((attribute) => attribute.key === "height_cm")
    expect(height?.appliesToCategoryIds.length).toBeGreaterThan(0)
  })

  it("suggests dropping the newer filters when they exhaust a deck", async () => {
    const w = await world()
    await liveTalent(w, "relax-no-id")
    const { api } = await booker(w, "deck-next-relax-new-filters")
    const { sessionId } = await api.deck.start({ filters: { ...w.filters, idVerified: true } })
    const page = await api.deck.next({ sessionId })
    expect(page.exhausted).toBe(true)
    expect(page.suggestions).toContainEqual({ filter: "idVerified", unlocks: 1 })
  })

  it("matches free-text attributes by substring in filters and in role scoring alike", async () => {
    const w = await world()
    const operator = await liveTalent(w, "text-arri")
    const other = await liveTalent(w, "text-red")
    const definitions = await db.select().from(schema.attributeDefinitions)
      .where(inArray(schema.attributeDefinitions.key, ["equipment", "genres"]))
    const id = (key: string) => definitions.find((row) => row.key === key)!.id
    await db.insert(schema.talentAttributes).values([
      { talentId: operator, definitionId: id("equipment"), valueText: "ARRI Alexa Mini, Sony FX6" },
      { talentId: operator, definitionId: id("genres"), valueText: "drama, thriller" },
      { talentId: other, definitionId: id("equipment"), valueText: "RED Komodo" },
      { talentId: other, definitionId: id("genres"), valueText: "comedy" },
    ])
    const { userId, api } = await booker(w, "text-attribute-filters")
    const equipment = (text: string) => ({ ...w.filters, attributes: { equipment: { anyOf: [text] } } })
    expect(ids(await api.search.query({ filters: equipment(" arri ") }))).toEqual([operator])
    expect(await api.search.count({ filters: equipment("Sony FX6") })).toEqual({ count: 1 })
    expect(await api.search.count({ filters: equipment("canon") })).toEqual({ count: 0 })

    const [project] = await db.insert(schema.projects).values({ bookerId: userId, name: "Lagos Nights" })
      .returning({ id: schema.projects.id })
    const [roleRow] = await db.insert(schema.roles).values({
      projectId: project!.id, name: "DOP", categoryId: w.categoryId,
      requirements: { genres: { anyOf: ["Drama"] } },
    }).returning({ id: schema.roles.id })
    const rows = await queue((await api.deck.start({ roleId: roleRow!.id })).sessionId)
    expect(rows.map((row) => row.talentId)).toEqual([operator, other])
    expect(rows[0]!.reasons).toContainEqual({ code: "role", contribution: 1, detail: { matched: ["genres"] } })
    expect(rows[1]!.reasons).not.toContainEqual(expect.objectContaining({ code: "role", detail: expect.anything() }))
  })

  it("materialises a ranked queue and keeps the session's filters", async () => {
    const w = await world()
    const pool = [await liveTalent(w, "pool-a"), await liveTalent(w, "pool-b")]
    const { userId, api } = await booker(w, "deck-session-booker")
    // The booker is also a live talent in the same category; their own card must not be queued.
    await db.insert(schema.talentProfiles).values({
      userId,
      slug: `deck-self-${tag()}`,
      displayName: "Booker Who Acts",
      cityId: w.cityId,
      status: "live",
      publishedAt: new Date(),
    })
    await db.insert(schema.talentCategories).values({ talentId: userId, categoryId: w.categoryId })

    const session = await api.deck.start({ goalCount: 50, filters: w.filters })
    expect(session).toMatchObject({ roleId: null, goalCount: 50, queued: 2 })

    const rows = await queue(session.sessionId)
    expect(rows.map((r) => r.position)).toEqual([0, 1])
    expect(rows.map((r) => r.talentId).sort()).toEqual([...pool].sort())
    // Same city as the booker and full quality; the test category has no vertical weight and
    // the fixture has no freshness or responsiveness. Default weights: geo 0.6, quality 0.8.
    expect(rows[0]).toMatchObject({
      score: "1.4000",
      reasons: [
        { code: "geo", contribution: 0.6, detail: { level: "city" } },
        { code: "quality", contribution: 0.8 },
      ],
      servedAt: null,
    })

    const [stored] = await db
      .select()
      .from(schema.deckSessions)
      .where(eq(schema.deckSessions.id, session.sessionId))
    expect(stored).toMatchObject({ bookerId: userId, goalCount: 50, filters: w.filters, endedAt: null })
  })

  it("gives sessions with different seeds different first-10 decks, and replays a seed exactly", async () => {
    const w = await world()
    for (let i = 0; i < 15; i++) await liveTalent(w, `pool-${i}`)
    const { userId } = await booker(w, "deck-session-seeds")
    const firstTen = async (seed: number) => {
      const input = { roleId: null, goalCount: null, filters: w.filters }
      const session = await startDeck(db, userId, input, seed)
      return (await queuedIds(session.sessionId)).slice(0, 10)
    }

    const a = await firstTen(1)
    const b = await firstTen(2)
    expect(a).toHaveLength(10)
    expect(b).not.toEqual(a)
    expect(await firstTen(1)).toEqual(a)
  })

  it("keeps out drafts, other categories, and talents outside the booker's country", async () => {
    const w = await world()
    const inScope = await liveTalent(w, "in-scope")
    const otherCategory = await liveTalent(w, "other-category", { categoryId: await category() })
    const abroad = await liveTalent(w, "abroad", { cityId: await city("GH") })
    const draft = await liveTalent(w, "draft")
    await db
      .update(schema.talentProfiles)
      .set({ status: "draft", publishedAt: null })
      .where(eq(schema.talentProfiles.userId, draft))

    const { api } = await booker(w, "deck-session-scope")
    const ids = await queuedIds((await api.deck.start({ filters: w.filters })).sessionId)
    expect(ids).toEqual([inScope])
    expect(ids).not.toContain(otherCategory)
    expect(ids).not.toContain(abroad)
  })

  it("falls back to the vertical's preferred categories when nothing names one", async () => {
    const w = await world()
    const preferred = await liveTalent(w, "preferred")
    const unpreferred = await liveTalent(w, "unpreferred", { categoryId: await category() })
    const { api } = await booker(w, "deck-session-vertical", "other")
    await db
      .insert(schema.verticalCategoryWeights)
      .values({ bookerVertical: "other", categoryId: w.categoryId, weight: "0.800" })

    const ids = await queuedIds((await api.deck.start()).sessionId)
    expect(ids).toContain(preferred)
    expect(ids).not.toContain(unpreferred)
  })

  it("hides a talent swiped for a role for 30 days, for that role only", async () => {
    const w = await world()
    const passed = await liveTalent(w, "passed")
    const other = await liveTalent(w, "other")
    const { userId, api } = await booker(w, "deck-session-decay")
    const roleA = await role(userId, { categoryId: w.categoryId })
    const roleB = await role(userId, { categoryId: w.categoryId })
    await db
      .insert(schema.swipes)
      .values({ bookerId: userId, talentId: passed, roleId: roleA, direction: "pass" })

    const forRole = async (roleId: string) =>
      queuedIds((await api.deck.start({ roleId })).sessionId)

    expect(await forRole(roleA)).toEqual([other])
    expect((await forRole(roleB)).sort()).toEqual([passed, other].sort())
    expect(ids(await api.search.query({ roleId: roleA }))).toEqual([other])
    expect(await api.search.count({ roleId: roleB })).toEqual({ count: 2 })

    // An undone swipe, or one older than the window, no longer hides the talent.
    await db.update(schema.swipes).set({ undoneAt: new Date() }).where(eq(schema.swipes.talentId, passed))
    expect(await forRole(roleA)).toContain(passed)
    await db
      .update(schema.swipes)
      .set({ undoneAt: null, createdAt: daysAgo(31) })
      .where(eq(schema.swipes.talentId, passed))
    expect(await forRole(roleA)).toContain(passed)
  })

  it("keeps out talents blocked in either direction", async () => {
    const w = await world()
    const blockedByBooker = await liveTalent(w, "blocked-by-booker")
    const blockedBooker = await liveTalent(w, "blocked-booker")
    const visible = await liveTalent(w, "visible")
    const { userId, api } = await booker(w, "deck-session-blocks")
    await db.insert(schema.blocks).values([
      { blockerId: userId, blockedId: blockedByBooker },
      { blockerId: blockedBooker, blockedId: userId },
    ])

    expect(await queuedIds((await api.deck.start({ filters: w.filters })).sessionId)).toEqual([visible])
    expect(ids(await api.search.query({ filters: w.filters }))).toEqual([visible])
  })

  it("searches bios and credits with the same keywords in results, counts and decks", async () => {
    const w = await world()
    const creditCity = await city()
    const bioMatch = await liveTalent(w, "keyword-bio")
    const creditMatch = await liveTalent(w, "keyword-credit", { cityId: creditCity })
    await liveTalent(w, "keyword-unrelated")
    await db.update(schema.talentProfiles).set({ bio: "Trained at Lufodo Academy" })
      .where(eq(schema.talentProfiles.userId, bioMatch))
    const [credit] = await db.insert(schema.credits).values({
      talentId: creditMatch, title: "A Lufodo Production", roleName: "Lead", productionCompany: "Stagehouse",
    }).returning({ id: schema.credits.id })
    const { api } = await booker(w, "deck-session-keywords")

    const filters = { ...w.filters, query: "  LUFODO  " }
    const matches = [bioMatch, creditMatch].sort()
    expect(ids(await api.search.query({ filters })).sort()).toEqual(matches)
    expect(await api.search.count({ filters })).toEqual({ count: 2 })
    const session = await api.deck.start({ filters })
    expect((await queuedIds(session.sessionId)).sort()).toEqual(matches)
    const page = await api.deck.next({ sessionId: session.sessionId })
    expect(page.suggestions).toContainEqual({ filter: "query", unlocks: 1 })
    expect(ids(await api.search.query({ filters: { ...filters, cityIds: [creditCity] } }))).toEqual([creditMatch])
    expect(ids(await api.search.query({ filters: { ...filters, query: '"Lufodo Academy"' } }))).toEqual([bioMatch])
    expect(ids(await api.search.query({ filters: { ...filters, query: "Lufodo -Academy" } }))).toEqual([creditMatch])
    expect(await api.search.count({ filters: { ...filters, query: "  " } })).toEqual({ count: 3 })

    // Punctuation alone, as when starting to type "-Academy", is no query rather than no match.
    for (const query of ["-", '"', "!!"]) {
      expect(await api.search.count({ filters: { ...filters, query } })).toEqual({ count: 3 })
    }
    // The last word still being typed matches as a prefix; an excluded last word doesn't.
    expect(await api.search.count({ filters: { ...filters, query: "Lufo" } })).toEqual({ count: 2 })
    expect(ids(await api.search.query({ filters: { ...filters, query: '"Lufodo Acad' } }))).toEqual([bioMatch])
    expect(ids(await api.search.query({ filters: { ...filters, query: "Lufodo -Acad" } })).sort()).toEqual(matches)
    // Phrases stay inside one field: role "Lead" and company "Stagehouse" aren't a phrase.
    expect(await api.search.count({ filters: { ...filters, query: '"Lead Stagehouse"' } })).toEqual({ count: 0 })
    expect(ids(await api.search.query({ filters: { ...filters, query: '"A Lufodo Production"' } }))).toEqual([creditMatch])

    // Accents are ignored on both sides.
    await db.update(schema.talentProfiles).set({ bio: "Trained at Lufodo Academy with Fúnmi Àdìsá. Albino" })
      .where(eq(schema.talentProfiles.userId, bioMatch))
    for (const query of ["Funmi Adisa", "Fúnmi", "FUNMI"]) {
      expect(ids(await api.search.query({ filters: { ...filters, query } }))).toEqual([bioMatch])
    }
    // Keywords can't stand in for a sensitive filter (8.4), included or excluded, and a partial
    // word never expands into one.
    for (const query of ["albino", "fair complexion", "Lufodo -albino", "light-skinned", "Fémale"]) {
      await expect(api.search.query({ filters: { ...filters, query } })).rejects.toMatchObject({ code: "BAD_REQUEST" })
      await expect(api.search.count({ filters: { ...filters, query } })).rejects.toMatchObject({ code: "BAD_REQUEST" })
    }
    expect(await api.search.count({ filters: { ...filters, query: "albi" } })).toEqual({ count: 0 })

    const saved = await api.search.savedFilters.create({ name: "Lufodo", filters })
    expect(saved.filters.query).toBe("LUFODO")

    // Edits replace old terms, including changes that don't touch the credit's talent ID.
    await db.update(schema.credits).set({ title: "The Rehearsal", roleName: "Lighting Designer", productionCompany: "New Company" })
      .where(eq(schema.credits.id, credit!.id))
    expect(ids(await api.search.query({ filters }))).toEqual([bioMatch])
    for (const query of ['"New Company"', '"Lighting Designer"']) {
      expect(ids(await api.search.query({ filters: { ...filters, query } }))).toEqual([creditMatch])
    }
    await db.delete(schema.credits).where(eq(schema.credits.id, credit!.id))
    expect(await api.search.count({ filters: { ...filters, query: '"New Company"' } })).toEqual({ count: 0 })
  })

  it("applies standard filters, never dropping a hidden rate", async () => {
    const w = await world()
    const cheap = await liveTalent(w, "cheap")
    const pricey = await liveTalent(w, "pricey")
    const hidden = await liveTalent(w, "hidden-rate")
    const verifiedOnly = await liveTalent(w, "verified-only-rate")
    for (const [talentId, rateDayMin, rateVisibility] of [
      [cheap, "50000", "public"],
      [pricey, "200000", "public"],
      [hidden, null, "hidden"],
      [verifiedOnly, "200000", "verified_bookers"],
    ] as const) {
      await db
        .update(schema.talentSearch)
        .set({ rateDayMin, rateVisibility, creditCount: 2 })
        .where(eq(schema.talentSearch.talentId, talentId))
    }
    const { api } = await booker(w, "deck-session-filters")

    // A minimum rate keeps talent whose quoted range reaches it: ₦200,000 tops out above ₦100,000.
    await db.update(schema.talentSearch).set({ rateDayMin: "80000", rateDayMax: "200000" })
      .where(eq(schema.talentSearch.talentId, pricey))
    const minimum = { ...w.filters, rateDayMin: 100000 }
    expect(await queuedIds((await api.deck.start({ filters: minimum })).sessionId)).toContain(pricey)
    const pricedPage = await api.search.query({ filters: minimum })
    expect(onRequestById(pricedPage)).toEqual(new Map([[pricey, false], [verifiedOnly, false], [hidden, true]]))
    expect(pricedPage.nextCursor).toBeNull()
    // Above everyone's range, only the hidden rate stays (as "on request").
    expect(await api.search.count({ filters: { ...w.filters, rateDayMin: 250000 } })).toEqual({ count: 1 })
    await db.update(schema.talentSearch).set({ rateDayMin: "200000", rateDayMax: null })
      .where(eq(schema.talentSearch.talentId, pricey))

    // A verified booker sees verified-only rates, so the budget applies to them.
    const filters = { ...w.filters, rateDayMax: 100000 }
    const affordable = await queuedIds((await api.deck.start({ filters })).sessionId)
    expect(affordable.sort()).toEqual([cheap, hidden].sort())
    const affordablePage = await api.search.query({ filters })
    expect(onRequestById(affordablePage)).toEqual(new Map([[cheap, false], [hidden, true]]))
    expect(affordablePage.nextCursor).toBeNull()
    // One list in quality order: an on-request talent who outranks a priced one comes first.
    await db.update(schema.talentSearch).set({ qualityScore: "90" }).where(eq(schema.talentSearch.talentId, hidden))
    await db.update(schema.talentSearch).set({ qualityScore: "40" }).where(eq(schema.talentSearch.talentId, cheap))
    expect((await api.search.query({ filters })).results).toEqual([
      { talentId: hidden, rateOnRequest: true },
      { talentId: cheap, rateOnRequest: false },
    ])
    expect(await api.search.count({ filters })).toEqual({ count: 2 })

    // An unverified booker can't see that rate. Filtering on it would reveal it, so it stays in.
    const unverified = await booker(w, "deck-session-filters-unverified")
    await db.delete(schema.verifications).where(eq(schema.verifications.userId, unverified.userId))
    const unverifiedDeck = await queuedIds((await unverified.api.deck.start({ filters })).sessionId)
    expect(unverifiedDeck.sort()).toEqual([cheap, hidden, verifiedOnly].sort())
    expect(await unverified.api.search.count({ filters })).toEqual({ count: 3 })

    // The cursor advances through a page containing only on-request talent, even with tied scores.
    await db.update(schema.talentSearch).set({ qualityScore: "50" })
      .where(inArray(schema.talentSearch.talentId, [hidden, verifiedOnly]))
    await db.update(schema.talentSearch).set({ qualityScore: "40" }).where(eq(schema.talentSearch.talentId, cheap))
    const [firstId, secondId] = [hidden, verifiedOnly].sort()
    const first = await unverified.api.search.query({ filters, limit: 1 })
    expect(first).toEqual({ results: [{ talentId: firstId, rateOnRequest: true }], nextCursor: `50.00~${firstId}` })
    const last = await unverified.api.search.query({ filters, limit: 2, cursor: first.nextCursor })
    expect(last).toEqual({
      results: [{ talentId: secondId, rateOnRequest: true }, { talentId: cheap, rateOnRequest: false }],
      nextCursor: null,
    })
    await expect(unverified.api.search.query({ filters, cursor: "https://example.com" }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" })

    const experienced = await queuedIds(
      (await api.deck.start({ filters: { ...w.filters, minCredits: 3 } })).sessionId,
    )
    expect(experienced).toEqual([])
  })

  it("gives deck and both search endpoints the same pool for standard attribute filters", async () => {
    const w = await world()
    const matches = await liveTalent(w, "matching-attributes")
    const misses = await liveTalent(w, "misses-attributes")
    const hidden = await liveTalent(w, "hides-attributes")
    const { api } = await booker(w, "shared-attribute-filters")
    const [language] = await db.insert(schema.languages).values({
      slug: `language-${tag()}`, name: "Yoruba",
    }).returning()
    createdLanguageIds.push(language!.id)
    const custom = `equipment_${tag()}`
    await db.insert(schema.attributeDefinitions).values({
      key: custom, label: "Equipment", tier: "standard", dataType: "multi_select", options: ["camera", "light"],
    })
    createdAttributeKeys.push(custom)
    const definitions = await db.select().from(schema.attributeDefinitions)
      .where(inArray(schema.attributeDefinitions.key, ["height_cm", "hair", "visible_tattoos", custom]))
    const definition = (key: string) => definitions.find((row) => row.key === key)!.id

    for (const [talentId, height, isVisible] of [
      [matches, "170", true], [misses, "180.1", true], [hidden, "175", false],
    ] as const) {
      await db.insert(schema.talentLanguages).values({ talentId, languageId: language!.id })
      await db.insert(schema.talentAttributes).values([
        { talentId, definitionId: definition("height_cm"), valueNum: height, isVisible },
        { talentId, definitionId: definition("hair"), valueText: "brown" },
        { talentId, definitionId: definition("visible_tattoos"), valueBool: false },
        { talentId, definitionId: definition(custom), valueText: "camera,light" },
      ])
    }
    const filters = {
      ...w.filters,
      attributes: {
        height_cm: { min: 170, max: 180 },
        hair: { anyOf: ["brown", "black"] },
        visible_tattoos: { equals: false },
        languages: { anyOf: [language!.slug] },
        [custom]: { anyOf: ["light"] },
      },
    }

    const search = await api.search.query({ filters })
    const deck = await api.deck.start({ filters })
    const deckIds = await queuedIds(deck.sessionId)
    expect(search).toEqual({ results: [{ talentId: matches, rateOnRequest: true }], nextCursor: null })
    const searchIds = ids(search)
    expect(new Set(deckIds)).toEqual(new Set(searchIds))
    expect(await api.search.count({ filters })).toEqual({ count: searchIds.length })

    await db.update(schema.talentAttributes).set({ isVisible: true }).where(and(
      eq(schema.talentAttributes.talentId, hidden),
      eq(schema.talentAttributes.definitionId, definition("height_cm")),
    ))
    expect(await api.search.count({ filters })).toEqual({ count: 2 })
    // A misspelled or retired language slug is an error, not a silent empty result.
    await expect(api.search.count({
      filters: { ...w.filters, attributes: { languages: { anyOf: [language!.slug, "yorba"] } } },
    })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("yorba") })

    // A definition change rewrites only that key in each affected projection.
    const attrsOf = async (talentId: string) => (await db.select({ attrs: schema.talentSearch.attrs })
      .from(schema.talentSearch).where(eq(schema.talentSearch.talentId, talentId)))[0]?.attrs
    await db.update(schema.attributeDefinitions).set({ tier: "sensitive" })
      .where(eq(schema.attributeDefinitions.id, definition(custom)))
    expect(await attrsOf(matches)).not.toHaveProperty(custom)
    expect(await attrsOf(matches)).toMatchObject({ height_cm: 170, hair: "brown" })
    await expect(api.search.query({ filters })).rejects.toMatchObject({ code: "BAD_REQUEST" })
    await db.update(schema.attributeDefinitions).set({ tier: "standard" })
      .where(eq(schema.attributeDefinitions.id, definition(custom)))
    expect(await attrsOf(matches)).toMatchObject({ [custom]: ["camera", "light"], height_cm: 170 })
    await db.update(schema.attributeDefinitions).set({ tier: "sensitive" })
      .where(eq(schema.attributeDefinitions.id, definition("height_cm")))
    try {
      expect(await attrsOf(hidden)).not.toHaveProperty("height_cm")
      await db.update(schema.talentAttributes).set({ isVisible: false }).where(and(
        eq(schema.talentAttributes.talentId, hidden),
        eq(schema.talentAttributes.definitionId, definition("height_cm")),
      ))
      await db.update(schema.attributeDefinitions).set({ tier: "standard" })
        .where(eq(schema.attributeDefinitions.id, definition("height_cm")))
      // Hidden by the talent: restoring the definition does not project it.
      expect(await attrsOf(hidden)).not.toHaveProperty("height_cm")
      expect(await attrsOf(matches)).toMatchObject({ height_cm: 170 })
    } finally {
      await db.update(schema.attributeDefinitions).set({ tier: "standard" })
        .where(eq(schema.attributeDefinitions.id, definition("height_cm")))
    }
  })

  it("rejects sensitive filters without an active briefed role, and never excludes on them", async () => {
    const w = await world()
    const [match, miss, hidden, unset] = await Promise.all([
      liveTalent(w, "sensitive-match"), liveTalent(w, "sensitive-miss"),
      liveTalent(w, "sensitive-hidden"), liveTalent(w, "sensitive-unset"),
    ])
    const pool = [match, miss, hidden, unset].sort()
    const [definition] = await db.select({ id: schema.attributeDefinitions.id }).from(schema.attributeDefinitions)
      .where(eq(schema.attributeDefinitions.key, "complexion"))
    await db.insert(schema.talentAttributes).values([
      { talentId: match, definitionId: definition!.id, valueText: "deep", isVisible: true },
      { talentId: miss, definitionId: definition!.id, valueText: "light", isVisible: true },
      { talentId: hidden, definitionId: definition!.id, valueText: "deep", isVisible: false },
    ])
    const { userId, api } = await booker(w, "deck-session-sensitive")
    const complexion = { attributes: { complexion: { anyOf: ["deep"] } } }
    const audit = schema.sensitiveFilterAudit
    const auditRows = () => db.select().from(audit).where(eq(audit.bookerId, userId)).orderBy(audit.createdAt)

    await expect(
      api.deck.start({ filters: { ...w.filters, ...complexion } }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("brief") })
    await expect(api.search.count({ filters: { ...w.filters, ...complexion } }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" })
    const unbriefed = await role(userId, { categoryId: w.categoryId })
    await expect(api.deck.start({ roleId: unbriefed, filters: complexion })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    })
    await expect(api.search.query({ roleId: unbriefed, filters: complexion })).rejects.toMatchObject({ code: "BAD_REQUEST" })
    expect(await auditRows()).toEqual([])
    expect(await db.select().from(schema.deckSessions).where(eq(schema.deckSessions.bookerId, userId))).toEqual([])
    // A deleted or foreign role still gets the standard catalog, so the panel keeps working.
    const missingRole = await api.search.filterOptions({ roleId: "00000000-0000-4000-8000-000000000000" })
    expect(missingRole.sensitiveAllowed).toBe(false)
    expect(missingRole.attributes.length).toBeGreaterThan(0)
    const lockedOptions = await api.search.filterOptions({ roleId: unbriefed })
    expect(lockedOptions.sensitiveAllowed).toBe(false)
    expect(lockedOptions.attributes.every(({ tier }) => tier === "standard")).toBe(true)

    const briefed = await role(userId, { categoryId: w.categoryId, brief: "Lead in a Lagos drama" })
    const options = await api.search.filterOptions({ roleId: briefed })
    expect(options.sensitiveAllowed).toBe(true)
    expect(options.attributes).toContainEqual(expect.objectContaining({ key: "complexion", tier: "sensitive" }))
    await expect(api.search.query({ roleId: briefed, filters: { attributes: { complexion: { equals: true } } } }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" })
    expect(await auditRows()).toEqual([])

    // Force the deck session insert to fail after the audit write. Both writes roll back.
    await expect(startDeck(db, userId, { roleId: briefed, filters: complexion, goalCount: -1 })).rejects.toThrow()
    expect(await auditRows()).toEqual([])

    const session = await api.deck.start({ roleId: briefed, filters: complexion })
    const queued = await queue(session.sessionId)
    const byId = new Map(queued.map((row) => [row.talentId, row]))
    expect(queued.map(({ talentId }) => talentId).sort()).toEqual(pool)
    expect(Number(byId.get(match)!.score)).toBeGreaterThan(Number(byId.get(unset)!.score))
    expect(Number(byId.get(unset)!.score)).toBeGreaterThan(Number(byId.get(miss)!.score))
    expect(byId.get(hidden)!.score).toBe(byId.get(unset)!.score)
    expect(ids(await api.search.query({ roleId: briefed, filters: complexion })).sort()).toEqual(pool)
    // Paging writes one audit row per search, on the first page, with the total match count.
    const auditedBeforePaging = (await auditRows()).length
    const firstPage = await api.search.query({ roleId: briefed, filters: complexion, limit: 1 })
    await api.search.query({ roleId: briefed, filters: complexion, limit: 1, cursor: firstPage.nextCursor })
    const pagingRows = (await auditRows()).slice(auditedBeforePaging)
    expect(pagingRows).toEqual([expect.objectContaining({ source: "search.query", resultCount: pool.length })])
    expect(await api.search.count({ roleId: briefed, filters: complexion })).toEqual({ count: pool.length })
    expect(await auditRows()).toEqual(expect.arrayContaining(["deck.start", "search.query", "search.count"].map((source) =>
      expect.objectContaining({ source, bookerId: userId, roleId: briefed, attributes: complexion.attributes, resultCount: pool.length }),
    )))

    const matchingTalent = caller(match)
    const optedOutTalent = caller(hidden)
    await matchingTalent.auth.enableMode({ mode: "talent" })
    await optedOutTalent.auth.enableMode({ mode: "talent" })
    expect((await matchingTalent.talent.studio.get()).editor.sensitiveMatches).toEqual([])
    const page = await api.deck.next({ sessionId: session.sessionId })
    expect(page.cards).toHaveLength(pool.length)
    expect(page.cards.every((card) => card.reasons.every(({ code }) => code !== "role"))).toBe(true)
    expect(JSON.stringify(page)).not.toContain("complexion")
    expect((await matchingTalent.talent.studio.get()).editor.sensitiveMatches).toEqual(["complexion"])
    expect((await optedOutTalent.talent.studio.get()).editor.sensitiveMatches).toEqual([])
    // The refill before that page queued nobody, so it logged nothing.
    expect(await auditRows()).not.toContainEqual(expect.objectContaining({ source: "deck.refill" }))

    // Attribution follows the talent's current choice: turning matching off, or clearing the
    // value, removes it.
    await matchingTalent.talent.attributes.set({ definitionKey: "complexion", isVisible: false })
    expect((await matchingTalent.talent.studio.get()).editor.sensitiveMatches).toEqual([])
    await matchingTalent.talent.attributes.set({ definitionKey: "complexion", isVisible: true })
    expect((await matchingTalent.talent.studio.get()).editor.sensitiveMatches).toEqual(["complexion"])
    await matchingTalent.talent.attributes.set({ definitionKey: "complexion" })
    expect((await matchingTalent.talent.studio.get()).editor.sensitiveMatches).toEqual([])

    const [ownedRole] = await db.select({ projectId: schema.roles.projectId })
      .from(schema.roles).where(eq(schema.roles.id, briefed))
    await api.project.archive({ projectId: ownedRole!.projectId })
    const countBeforeRejection = (await auditRows()).length
    await expect(api.search.query({ roleId: briefed, filters: complexion })).rejects.toMatchObject({
      code: "BAD_REQUEST", message: expect.stringContaining("active role"),
    })
    expect((await auditRows()).length).toBe(countBeforeRejection)

    // The audit trail outlives the booker profile.
    await db.delete(schema.bookerProfiles).where(eq(schema.bookerProfiles.userId, userId))
    expect((await auditRows()).length).toBe(countBeforeRejection)
  })

  it("keeps a withheld multi-select sensitive value neutral", async () => {
    const w = await world()
    const key = `sensitive_multi_${tag()}`
    const [definition] = await db.insert(schema.attributeDefinitions).values({
      key, label: "Test sensitive", tier: "sensitive", dataType: "multi_select", options: ["x", "y", "prefer_not_to_say"],
    }).returning({ id: schema.attributeDefinitions.id })
    createdAttributeKeys.push(key)
    const [withheld, unset, mixed] = await Promise.all([
      liveTalent(w, "sensitive-withheld"), liveTalent(w, "sensitive-multi-unset"), liveTalent(w, "sensitive-mixed"),
    ])
    await db.insert(schema.talentAttributes).values([
      { talentId: withheld, definitionId: definition!.id, valueText: "prefer_not_to_say", isVisible: true },
      { talentId: mixed, definitionId: definition!.id, valueText: "prefer_not_to_say,y", isVisible: true },
    ])
    const { userId, api } = await booker(w, "sensitive-multi-withheld")
    const briefed = await role(userId, { categoryId: w.categoryId, brief: "Lead in a Lagos drama" })
    const session = await api.deck.start({ roleId: briefed, filters: { attributes: { [key]: { anyOf: ["x"] } } } })
    const byId = new Map((await queue(session.sessionId)).map((row) => [row.talentId, row]))
    // Withholding scores like having nothing on record; a real other answer still counts as a miss.
    expect(byId.get(withheld)!.score).toBe(byId.get(unset)!.score)
    expect(Number(byId.get(mixed)!.score)).toBeLessThan(Number(byId.get(unset)!.score))
  })

  it("rejects unknown attributes and incorrectly typed standard filters", async () => {
    const w = await world()
    const { api } = await booker(w, "deck-session-attributes")
    await expect(
      api.deck.start({ filters: { attributes: { shoe_colour: { anyOf: ["red"] } } } }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("Unknown") })
    await expect(
      api.deck.start({ filters: { attributes: { height_cm: { equals: true } } } }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("range") })
    await expect(api.search.query({ filters: { attributes: { constructor: { equals: true } } } }))
      .rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("Unknown") })
  })

  it("records the booker's own role and rejects anyone else's", async () => {
    const w = await world()
    const owner = await booker(w, "deck-session-owner")
    const roleId = await role(owner.userId)

    const session = await owner.api.deck.start({ roleId })
    expect(session.roleId).toBe(roleId)

    const other = await booker(w, "deck-session-other")
    await expect(other.api.deck.start({ roleId })).rejects.toMatchObject({ code: "NOT_FOUND" })
    await expect(other.api.search.query({ roleId })).rejects.toMatchObject({ code: "NOT_FOUND" })
  })

  it("ranks a role's language match first without dropping the talent who misses it", async () => {
    const w = await world()
    const [yoruba] = await db
      .insert(schema.languages)
      .values({ slug: `yoruba-${tag()}`, name: "Yoruba" })
      .returning({ id: schema.languages.id, slug: schema.languages.slug })
    createdLanguageIds.push(yoruba!.id)
    const misses = await liveTalent(w, "misses-language")
    const speaker = await liveTalent(w, "speaks-yoruba")
    await db.insert(schema.talentLanguages).values({ talentId: speaker, languageId: yoruba!.id })
    const { userId, api } = await booker(w, "deck-session-role-match")
    const [project] = await db
      .insert(schema.projects)
      .values({ bookerId: userId, name: "Lagos Nights" })
      .returning({ id: schema.projects.id })
    const [roleRow] = await db
      .insert(schema.roles)
      .values({
        projectId: project!.id,
        name: "Lead",
        categoryId: w.categoryId,
        requirements: { languages: { anyOf: [yoruba!.slug] } },
      })
      .returning({ id: schema.roles.id })

    const rows = await queue((await api.deck.start({ roleId: roleRow!.id })).sessionId)
    expect(rows.map((r) => r.talentId)).toEqual([speaker, misses])
    expect(rows[0]!.reasons).toContainEqual({
      code: "role",
      contribution: 1,
      detail: { matched: ["languages"] },
    })
    // No languages on record is unknown, not a miss: half the role weight, and nothing named
    // as matched, so the card's reason string (5.11) won't claim a role match.
    expect(rows[1]!.reasons).toContainEqual({ code: "role", contribution: 0.5 })
  })

  it("serves a Lagos Yoruba actress on a Yoruba role with a reason a booker can read", async () => {
    const w = await world()
    const [yoruba] = await db
      .insert(schema.languages)
      .values({ slug: `yoruba-${tag()}`, name: "Yoruba" })
      .returning({ id: schema.languages.id, slug: schema.languages.slug })
    createdLanguageIds.push(yoruba!.id)
    const misses = await liveTalent(w, "why-misses")
    const actress = await liveTalent(w, "why-actress")
    await db.insert(schema.talentLanguages).values({ talentId: actress, languageId: yoruba!.id })
    const { userId, api } = await booker(w, "deck-session-why")
    const roleId = await role(userId, { categoryId: w.categoryId })
    await db
      .update(schema.roles)
      .set({ requirements: { languages: { anyOf: [yoruba!.slug] } } })
      .where(eq(schema.roles.id, roleId))

    const { sessionId } = await api.deck.start({ roleId })
    const stored = await queue(sessionId)
    const { cards } = await api.deck.next({ sessionId })
    expect(cards.map((c) => c.talent.profile.userId)).toEqual([actress, misses])
    // The same reasons scoring stored, read out: the role match names the language, the geo
    // term the city, both as the card itself shows them.
    expect(cards[0]!.reasons).toEqual(stored[0]!.reasons)
    expect(cards[0]!.reasonText).toBe("Speaks Yoruba · In Lagos · Matches your role")
    // No language on record isn't a match, so the line claims none; quality 100 fills the room.
    expect(cards[1]!.reasonText).toBe("In Lagos · Strong portfolio")
  })

  it("reads term weights from ranking_weights", async () => {
    const w = await world()
    await liveTalent(w, "weighted")
    const { api } = await booker(w, "deck-session-weights")
    await db.insert(schema.rankingWeights).values({ key: "w_quality", value: "0" })
    createdWeightKeys.push("w_quality")
    clearRankingWeightsCache()

    const [row] = await queue((await api.deck.start({ filters: w.filters })).sessionId)
    expect(row!.score).toBe("0.6000")
    expect(row!.reasons.map((r) => r.code)).toEqual(["geo"])
  })

  it("demotes a talent seen too often this week, without dropping them", async () => {
    const w = await world()
    const busy = await liveTalent(w, "busy")
    const quiet = await liveTalent(w, "quiet")
    const today = new Date().toISOString().slice(0, 10)
    await db.insert(schema.talentExposureDaily).values({ talentId: busy, day: today, impressions: 500 })
    const { api } = await booker(w, "deck-session-exposure")

    const rows = await queue((await api.deck.start({ filters: w.filters })).sessionId)
    expect(rows.map((r) => r.talentId)).toEqual([quiet, busy])
    const penalty = rows[1]!.reasons.find((r) => r.code === "exposure")
    expect(penalty?.contribution).toBeLessThan(0)
    // The reasons still add up to the stored score.
    const sum = rows[1]!.reasons.reduce((total, r) => total + r.contribution, 0)
    expect(sum).toBeCloseTo(Number(rows[1]!.score), 4)
  })

  it("needs a finished booker profile", async () => {
    const userId = await newUser("deck-session-no-profile")
    const api = caller(userId)
    await api.auth.enableMode({ mode: "booker" })
    await expect(api.deck.start()).rejects.toMatchObject({ code: "PRECONDITION_FAILED" })
  })
})

describe("deck.next", () => {
  afterEach(cleanupDeckFixtures)

  it("serves the queue in order, page by page, recording an impression for each card", async () => {
    const w = await world()
    for (let i = 0; i < 5; i++) await liveTalent(w, `paged-${i}`)
    const { api } = await booker(w, "deck-next-paging")
    const { sessionId } = await api.deck.start({ filters: w.filters })
    const queued = await queuedIds(sessionId)

    const first = await api.deck.next({ sessionId, limit: 3 })
    const second = await api.deck.next({ sessionId, limit: 3 })
    expect(first.cards.map((c) => c.position)).toEqual([0, 1, 2])
    expect(second.cards.map((c) => c.position)).toEqual([3, 4])
    expect([...first.cards, ...second.cards].map((c) => c.talent.profile.userId)).toEqual(queued)
    expect(first.exhausted).toBe(false)
    expect(second.exhausted).toBe(true)
    expect(first.cards[0]!.reasons.map((r) => r.code)).toContain("quality")

    const rows = await queue(sessionId)
    expect(rows.every((r) => r.servedAt !== null)).toBe(true)
    const impressions = await db
      .select()
      .from(schema.deckImpressions)
      .where(eq(schema.deckImpressions.sessionId, sessionId))
    expect(impressions.map((r) => r.position).sort()).toEqual([0, 1, 2, 3, 4])
    const [exposure] = await db
      .select()
      .from(schema.talentExposureDaily)
      .where(eq(schema.talentExposureDaily.talentId, queued[0]!))
    expect(exposure!.impressions).toBe(1)
  })

  it("keeps paging the materialised order when scores change mid-session", async () => {
    const w = await world()
    for (let i = 0; i < 6; i++) await liveTalent(w, `stable-${i}`)
    const { api } = await booker(w, "deck-next-stable")
    const { sessionId } = await api.deck.start({ filters: w.filters })
    const queued = await queuedIds(sessionId)

    await api.deck.next({ sessionId, limit: 2 })
    // The last-queued talent jumps to the top of any new ranking; this session must not notice.
    await db
      .update(schema.talentSearch)
      .set({ qualityScore: "0" })
      .where(eq(schema.talentSearch.talentId, queued[2]!))
    const page = await api.deck.next({ sessionId, limit: 4 })
    expect(page.cards.map((c) => c.talent.profile.userId)).toEqual(queued.slice(2))
  })

  it("refills from talent published after the session started, never repeating a card", async () => {
    const w = await world()
    const early = await liveTalent(w, "early")
    const { api } = await booker(w, "deck-next-refill")
    const { sessionId } = await api.deck.start({ filters: w.filters })
    const late = await liveTalent(w, "late")

    const page = await api.deck.next({ sessionId, limit: 5 })
    expect(page.cards.map((c) => c.talent.profile.userId)).toEqual([early, late])
    expect((await queue(sessionId)).map((r) => r.position)).toEqual([0, 1])
    expect(await api.deck.next({ sessionId })).toMatchObject({ cards: [], exhausted: true })
  })

  it("on an over-filtered deck, suggests the filters to drop, ranked by what each unlocks", async () => {
    const w = await world()
    const experienced = await liveTalent(w, "experienced")
    const reels = [await liveTalent(w, "reel-a"), await liveTalent(w, "reel-b")]
    await db
      .update(schema.talentSearch)
      .set({ creditCount: 6 })
      .where(eq(schema.talentSearch.talentId, experienced))
    for (const id of reels) {
      await db.update(schema.talentSearch).set({ hasShowreel: true }).where(eq(schema.talentSearch.talentId, id))
    }
    const { userId, api } = await booker(w, "deck-next-exhausted")
    const roleId = await role(userId, { categoryId: w.categoryId })

    const { sessionId, queued } = await api.deck.start({
      roleId,
      filters: { minCredits: 5, hasShowreel: true },
    })
    expect(queued).toBe(0)
    expect(await api.deck.next({ sessionId })).toEqual({
      cards: [],
      exhausted: true,
      suggestions: [
        { filter: "minCredits", unlocks: 2 },
        { filter: "hasShowreel", unlocks: 1 },
      ],
    })
  })

  it("suggests dropping a standard attribute filter, one key at a time", async () => {
    const w = await world()
    const [tall, short] = [await liveTalent(w, "relax-tall"), await liveTalent(w, "relax-short")]
    const [height] = await db.select().from(schema.attributeDefinitions)
      .where(eq(schema.attributeDefinitions.key, "height_cm"))
    await db.insert(schema.talentAttributes).values([
      { talentId: tall, definitionId: height!.id, valueNum: "192" },
      { talentId: short, definitionId: height!.id, valueNum: "165" },
    ])
    const { api } = await booker(w, "deck-next-relax-attribute")
    const { sessionId } = await api.deck.start({
      filters: { ...w.filters, attributes: { height_cm: { min: 190 } } },
    })
    expect((await api.deck.next({ sessionId })).cards.map((c) => c.talent.profile.userId)).toEqual([tall])
    const exhausted = await api.deck.next({ sessionId })
    expect(exhausted.exhausted).toBe(true)
    expect(exhausted.suggestions).toContainEqual({ filter: "attributes", attributeKey: "height_cm", unlocks: 1 })
  })

  it("keeps serving a session whose filters stopped passing after it started", async () => {
    const w = await world()
    const talents = [await liveTalent(w, "resume-a"), await liveTalent(w, "resume-b")]
    const [hair] = await db.select().from(schema.attributeDefinitions)
      .where(eq(schema.attributeDefinitions.key, "hair"))
    await db.insert(schema.talentAttributes).values(
      talents.map((talentId) => ({ talentId, definitionId: hair!.id, valueText: "brown" })),
    )
    const { userId, api } = await booker(w, "deck-next-resume")
    const roleId = await role(userId, { categoryId: w.categoryId, brief: "Lead in a Lagos drama" })
    const { sessionId } = await api.deck.start({
      roleId,
      filters: { attributes: { complexion: { anyOf: ["deep"] }, hair: { anyOf: ["brown"] } } },
    })
    expect((await api.deck.next({ sessionId, limit: 1 })).cards).toHaveLength(1)

    // The project is archived and ops makes the hair filter sensitive, both mid-session.
    const [owned] = await db.select({ projectId: schema.roles.projectId })
      .from(schema.roles).where(eq(schema.roles.id, roleId))
    await api.project.archive({ projectId: owned!.projectId })
    await db.update(schema.attributeDefinitions).set({ tier: "sensitive" })
      .where(eq(schema.attributeDefinitions.id, hair!.id))
    try {
      const page = await api.deck.next({ sessionId })
      expect(page.cards).toHaveLength(1)
      expect(page.exhausted).toBe(true)
      // A new session with the same filters is still refused.
      await expect(api.deck.start({ roleId, filters: { attributes: { complexion: { anyOf: ["deep"] } } } }))
        .rejects.toMatchObject({ code: "BAD_REQUEST" })
    } finally {
      await db.update(schema.attributeDefinitions).set({ tier: "standard" })
        .where(eq(schema.attributeDefinitions.id, hair!.id))
    }
  })

  it("skips a queued talent who went offline or blocked the booker mid-session", async () => {
    const w = await world()
    const unpublished = await liveTalent(w, "unpublished")
    const blocker = await liveTalent(w, "blocker")
    const kept = await liveTalent(w, "kept")
    const { userId, api } = await booker(w, "deck-next-skips")
    const { sessionId } = await api.deck.start({ filters: w.filters })

    await db
      .update(schema.talentProfiles)
      .set({ status: "draft", publishedAt: null })
      .where(eq(schema.talentProfiles.userId, unpublished))
    await db.insert(schema.blocks).values({ blockerId: blocker, blockedId: userId })

    const page = await api.deck.next({ sessionId })
    expect(page.cards.map((c) => c.talent.profile.userId)).toEqual([kept])
    expect(page.exhausted).toBe(true)
    const impressions = await db
      .select()
      .from(schema.deckImpressions)
      .where(and(eq(schema.deckImpressions.sessionId, sessionId)))
    expect(impressions.map((r) => r.talentId)).toEqual([kept])
  })

  it("serves only the booker's own session", async () => {
    const w = await world()
    const owner = await booker(w, "deck-next-owner")
    const { sessionId } = await owner.api.deck.start({ filters: w.filters })
    const other = await booker(w, "deck-next-intruder")
    await expect(other.api.deck.next({ sessionId })).rejects.toMatchObject({ code: "NOT_FOUND" })
  })
})
