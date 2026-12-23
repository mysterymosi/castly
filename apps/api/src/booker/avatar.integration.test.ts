import { randomUUID } from "node:crypto"

import { schema } from "@workspace/db"
import { eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { deleteUnusedMedia } from "../media/cleanup.js"
import { booker, caller, cleanupDeckFixtures, liveTalent, newUser, world } from "../test/deck-fixtures.js"

type Media = typeof schema.mediaAssets.$inferInsert

/** An uploaded image; a `local-` ref has no provider file, so cleanup makes no network call. */
async function image(ownerId: string, values: Partial<Media> = {}) {
  const id = randomUUID()
  await db.insert(schema.mediaAssets).values({
    id,
    ownerId,
    kind: "image",
    provider: "supabase",
    providerRef: `local-${id}`,
    status: "ready",
    ...values,
  })
  return id
}

async function mediaCount(id: string) {
  return (await db.select().from(schema.mediaAssets).where(eq(schema.mediaAssets.id, id))).length
}

describe("booker.setAvatar", () => {
  afterEach(cleanupDeckFixtures)

  it("sets a photo, which the profile returns and later edits keep", async () => {
    const w = await world()
    const { userId, api } = await booker(w, "avatar-set")
    expect((await api.booker.getProfile()).profile?.avatarUrl).toBeNull()

    const photo = await image(userId)
    const saved = await api.booker.setAvatar({ mediaId: photo })
    expect(saved.profile?.avatarUrl).toContain(`local-${photo}`)

    const edited = await api.booker.updateProfile({
      vertical: "producer",
      companyName: "Lagoon Pictures",
      cityId: w.cityId,
      typicalProjectTypes: ["film"],
    })
    expect(edited.profile?.avatarUrl).toBe(saved.profile?.avatarUrl)

    // In use, so neither a cleanup nor the sweep behind it takes the photo.
    expect(await deleteUnusedMedia(db, [photo], { ownerId: userId })).toEqual([])
    // Setting the same photo again keeps it too.
    await api.booker.setAvatar({ mediaId: photo })
    expect(await mediaCount(photo)).toBe(1)
  })

  it("replaces a photo and deletes the old one", async () => {
    const { userId, api } = await booker(await world(), "avatar-replace")
    const [first, second] = [await image(userId), await image(userId)]
    await api.booker.setAvatar({ mediaId: first })
    const replaced = await api.booker.setAvatar({ mediaId: second })
    expect(replaced.profile?.avatarUrl).toContain(`local-${second}`)
    await expect.poll(() => mediaCount(first), { timeout: 3000 }).toBe(0)
    expect(await mediaCount(second)).toBe(1)
  })

  it("clears the photo and deletes it; clearing again is a no-op", async () => {
    const { userId, api } = await booker(await world(), "avatar-clear")
    const photo = await image(userId)
    await api.booker.setAvatar({ mediaId: photo })
    expect((await api.booker.setAvatar({ mediaId: null })).profile?.avatarUrl).toBeNull()
    await expect.poll(() => mediaCount(photo), { timeout: 3000 }).toBe(0)
    expect((await api.booker.setAvatar({ mediaId: null })).profile?.avatarUrl).toBeNull()
  })

  it("takes only the booker's own images that went through", async () => {
    const w = await world()
    const { userId, api } = await booker(w, "avatar-rules")
    const other = await booker(w, "avatar-other")
    const mine = await image(userId)
    await api.booker.setAvatar({ mediaId: mine })

    const refused = [
      await image(other.userId),
      await image(userId, { kind: "video", provider: "mux" }),
      await image(userId, { status: "failed" }),
      await image(userId, { status: "quarantined" }),
      randomUUID(),
    ]
    for (const mediaId of refused) {
      await expect(api.booker.setAvatar({ mediaId })).rejects.toMatchObject({ code: "BAD_REQUEST" })
    }
    expect((await api.booker.getProfile()).profile?.avatarUrl).toContain(`local-${mine}`)
    expect(await mediaCount(refused[0]!)).toBe(1)
  })

  it("shows a photo only while its media is ready", async () => {
    const { userId, api } = await booker(await world(), "avatar-ready")
    const photo = await image(userId, { status: "processing" })
    expect((await api.booker.setAvatar({ mediaId: photo })).profile?.avatarUrl).toBeNull()
    const setStatus = (status: "ready" | "quarantined") =>
      db.update(schema.mediaAssets).set({ status }).where(eq(schema.mediaAssets.id, photo))
    await setStatus("ready")
    expect((await api.booker.getProfile()).profile?.avatarUrl).toContain(`local-${photo}`)
    await setStatus("quarantined")
    expect((await api.booker.getProfile()).profile?.avatarUrl).toBeNull()
  })

  it("needs a booker profile", async () => {
    const userId = await newUser("avatar-no-profile")
    const api = caller(userId)
    await api.auth.enableMode({ mode: "booker" })
    await expect(api.booker.setAvatar({ mediaId: await image(userId) })).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    })
  })

  it("reaches the talent with the interest, the match and the inbox", async () => {
    const w = await world()
    const talentId = await liveTalent(w, "avatar-talent")
    await db.insert(schema.userModes).values({ userId: talentId, mode: "talent" }).onConflictDoNothing()
    const talent = caller(talentId)
    const b = await booker(w, "avatar-seen")
    const photo = await image(b.userId)
    await b.api.booker.setAvatar({ mediaId: photo })

    const { sessionId } = await b.api.deck.start({ filters: w.filters })
    const page = await b.api.deck.next({ sessionId, limit: 20 })
    const position = page.cards.find((c) => c.talent.profile.userId === talentId)!.position
    await b.api.deck.swipe({ sessionId, position, direction: "interest" })

    const [interest] = (await talent.interest.listIncoming()).interests
    expect(interest?.booker.avatarUrl).toContain(`local-${photo}`)

    const { matchId } = await talent.interest.accept({ interestId: interest!.id })
    expect((await talent.match.get({ matchId })).counterpart.avatarUrl).toContain(`local-${photo}`)
    const inbox = await talent.match.list({ mode: "talent", view: "matches" })
    expect(inbox.items[0]?.counterpart.avatarUrl).toContain(`local-${photo}`)
    // The booker's side shows the talent, never the booker's own photo.
    expect((await b.api.match.get({ matchId })).counterpart.avatarUrl).toBeNull()
  })
})
