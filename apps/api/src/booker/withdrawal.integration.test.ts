import { setTimeout as sleep } from "node:timers/promises"

import { schema, type Db } from "@workspace/db"
import type { ProfessionalWithdrawalReason } from "@workspace/schema"
import { eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { publishRoles, talentIn } from "../test/board-fixtures.js"
import { booker, caller, cleanupDeckFixtures, newUser, tag, world, type Caller, type World } from "../test/deck-fixtures.js"
import { withdrawVerification } from "./withdrawal.js"

const { interests, roles, verifications } = schema

async function newAdmin() {
  const adminId = await newUser(`withdrawal-admin-${tag()}`)
  await db.insert(schema.userModes).values({ userId: adminId, mode: "admin" })
  return { adminId, api: caller(adminId).admin.verification }
}

async function approvalOf(userId: string) {
  const [row] = await db.select().from(verifications).where(eq(verifications.userId, userId))
  return row!
}

/** Opens a deck and returns a swipe for each of its cards. */
async function dealt(w: World, api: Caller) {
  const { sessionId } = await api.deck.start({ filters: w.filters })
  const { cards } = await api.deck.next({ sessionId, limit: 5 })
  return cards.map((card) => ({ sessionId, position: card.position }))
}

const interestsOf = (bookerId: string) => db.select().from(interests).where(eq(interests.bookerId, bookerId))
const publishedOf = async (ids: string[]) => {
  const rows = await Promise.all(ids.map((id) => db.select().from(roles).where(eq(roles.id, id))))
  return rows.flat().filter((role) => role.isPublished).map((role) => role.id)
}

/** Runs `action` while a withdrawal is finished but not yet committed, so its access check still passes. */
async function duringWithdrawal(adminId: string, verificationId: string, action: () => Promise<unknown>) {
  let result: Promise<unknown> | undefined
  await db.transaction(async (tx) => {
    await withdrawVerification(tx as unknown as Db, adminId, { verificationId, reason: "misconduct" })
    result = action().then(() => "succeeded", (error: { code?: string }) => error.code)
    await sleep(400)
  })
  return result
}

describe("withdrawing a booker's verification", () => {
  afterEach(cleanupDeckFixtures)

  it("turns off everything approval turned on", async () => {
    const w = await world()
    await talentIn(w)
    await talentIn(w)
    const b = await publishRoles(w, [{ name: "Lead" }])
    const cards = await dealt(w, b.api)
    await b.api.deck.swipe({ ...cards[0]!, direction: "interest" })
    const [sent] = await interestsOf(b.userId)
    const { conversationId, matchId } = await caller(sent!.talentId).interest.accept({ interestId: sent!.id })

    const { adminId, api } = await newAdmin()
    const before = await approvalOf(b.userId)
    await expect(api.withdraw({ verificationId: before.id, reason: "misconduct" })).resolves.toEqual({ ok: true })

    const forbidden = { code: "FORBIDDEN" }
    await expect(b.api.deck.swipe({ ...cards[1]!, direction: "interest" })).rejects.toMatchObject(forbidden)
    await expect(b.api.message.send({ conversationId, body: "Hello" })).rejects.toMatchObject(forbidden)
    await expect(b.api.role.publish({ roleId: b.ids[0]! })).rejects.toMatchObject(forbidden)
    // A brief is text the talent reads in the chat, so it counts as contact.
    await expect(b.api.match.attachBrief({ matchId, roleId: b.ids[0]! })).rejects.toMatchObject(forbidden)
    await expect(b.api.deck.swipe({ ...cards[1]!, direction: "pass" })).resolves.toBeTruthy()
    await expect(caller(sent!.talentId).message.send({ conversationId, body: "Still there?" })).resolves.toBeTruthy()

    await expect(b.api.booker.professionalVerification.status()).resolves.toMatchObject({
      state: "retry", withdrawalReason: "misconduct", reviewReason: null, attemptsRemaining: 3,
    })
    expect((await b.api.booker.getProfile()).profile!.verificationTier).not.toBe("professional")
    expect(await approvalOf(b.userId)).toEqual({
      ...before, withdrawnAt: expect.any(Date), withdrawnBy: adminId, withdrawalReason: "misconduct",
    })
  })

  it("takes the booker's roles off the board and leaves other bookers' roles up", async () => {
    const w = await world()
    const b = await publishRoles(w, [{ name: "One" }, { name: "Two" }])
    const other = await publishRoles(w, [{ name: "Theirs" }])
    const { api } = await newAdmin()
    await api.withdraw({ verificationId: (await approvalOf(b.userId)).id, reason: "misconduct" })
    expect(await publishedOf([...b.ids, ...other.ids])).toEqual(other.ids)
    // Not a takedown of the role itself: the booker can publish it once approved again.
    const [role] = await db.select().from(roles).where(eq(roles.id, b.ids[0]!))
    expect(role).toMatchObject({ publishedAt: null, boardRemovedAt: null })
  })

  it("closes unanswered interests and leaves accepted ones alone", async () => {
    const w = await world()
    await talentIn(w)
    await talentIn(w)
    const b = await booker(w, "withdrawal-interests")
    for (const card of await dealt(w, b.api)) await b.api.deck.swipe({ ...card, direction: "interest" })
    const [accepted, open] = await interestsOf(b.userId)
    await caller(accepted!.talentId).interest.accept({ interestId: accepted!.id })
    const { api } = await newAdmin()
    await api.withdraw({ verificationId: (await approvalOf(b.userId)).id, reason: "evidence_not_theirs" })

    const after = await interestsOf(b.userId)
    expect(after.find((row) => row.id === accepted!.id)?.status).toBe("accepted")
    expect(after.find((row) => row.id === open!.id)?.status).toBe("expired")
    await expect(caller(open!.talentId).interest.accept({ interestId: open!.id }))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" })
    expect(await db.select().from(schema.matches).where(eq(schema.matches.bookerId, b.userId))).toHaveLength(1)
  })

  it("withdraws every active approval the booker holds", async () => {
    const b = await booker(await world(), "withdrawal-two")
    await db.insert(verifications).values({
      userId: b.userId, tier: "professional", provider: "cac", providerRef: "RC123456", status: "approved",
    })
    const { api } = await newAdmin()
    await api.withdraw({ verificationId: (await approvalOf(b.userId)).id, reason: "no_longer_valid" })
    await expect(b.api.booker.professionalVerification.status()).resolves.toMatchObject({ state: "retry" })
  })

  it("refuses a second withdrawal and keeps the first reason", async () => {
    const b = await booker(await world(), "withdrawal-twice")
    const [one, two] = [await newAdmin(), await newAdmin()]
    const { id: verificationId } = await approvalOf(b.userId)
    const reasons: ProfessionalWithdrawalReason[] = ["misconduct", "no_longer_valid"]
    const outcomes = await Promise.allSettled([
      one.api.withdraw({ verificationId, reason: reasons[0]! }),
      two.api.withdraw({ verificationId, reason: reasons[1]! }),
    ])
    const winner = outcomes.findIndex((outcome) => outcome.status === "fulfilled")
    expect(outcomes[1 - winner]).toMatchObject({ status: "rejected", reason: { code: "CONFLICT" } })
    expect((await approvalOf(b.userId)).withdrawalReason).toBe(reasons[winner])
  })

  it("sends no interest when a swipe races the withdrawal", async () => {
    const w = await world()
    await talentIn(w)
    const b = await booker(w, "withdrawal-swipe-race")
    const [card] = await dealt(w, b.api)
    const { adminId } = await newAdmin()
    const outcome = await duringWithdrawal(adminId, (await approvalOf(b.userId)).id, () =>
      b.api.deck.swipe({ ...card!, direction: "interest" }))
    expect(outcome).toBe("FORBIDDEN")
    expect(await interestsOf(b.userId)).toEqual([])
  })

  it("publishes nothing when a publish races the withdrawal", async () => {
    const w = await world()
    const b = await publishRoles(w, [{ name: "Race" }])
    const roleId = b.ids[0]!
    await b.api.role.unpublish({ roleId })
    const { adminId } = await newAdmin()
    const outcome = await duringWithdrawal(adminId, (await approvalOf(b.userId)).id, () => b.api.role.publish({ roleId }))
    expect(outcome).toBe("FORBIDDEN")
    expect(await publishedOf([roleId])).toEqual([])
  })

  it("shares no brief when attaching one races the withdrawal", async () => {
    const w = await world()
    await talentIn(w)
    const b = await publishRoles(w, [{ name: "Brief race" }])
    const [card] = await dealt(w, b.api)
    await b.api.deck.swipe({ ...card!, direction: "interest" })
    const [sent] = await interestsOf(b.userId)
    const { matchId } = await caller(sent!.talentId).interest.accept({ interestId: sent!.id })
    const { adminId } = await newAdmin()
    const outcome = await duringWithdrawal(adminId, (await approvalOf(b.userId)).id, () =>
      b.api.match.attachBrief({ matchId, roleId: b.ids[0]! }))
    expect(outcome).toBe("FORBIDDEN")
    const [match] = await db.select().from(schema.matches).where(eq(schema.matches.id, matchId))
    expect(match!.brief).toBeNull()
  })

  it("sends no message when one races the withdrawal, and still lets the talent write", async () => {
    const w = await world()
    await talentIn(w)
    const b = await booker(w, "withdrawal-message-race")
    const [card] = await dealt(w, b.api)
    await b.api.deck.swipe({ ...card!, direction: "interest" })
    const [sent] = await interestsOf(b.userId)
    const talent = caller(sent!.talentId)
    const { conversationId } = await talent.interest.accept({ interestId: sent!.id })
    const { adminId } = await newAdmin()
    const outcome = await duringWithdrawal(adminId, (await approvalOf(b.userId)).id, () =>
      b.api.message.send({ conversationId, body: "Are you free?" }))
    expect(outcome).toBe("FORBIDDEN")
    await talent.message.send({ conversationId, body: "Hello" })
    expect((await talent.message.list({ conversationId })).messages.map((m) => m.body)).toEqual(["Hello"])
  })

  it("lets the booker apply again, and shows the reviewer why they lost it", async () => {
    const w = await world()
    const b = await publishRoles(w, [{ name: "Again" }])
    const { api } = await newAdmin()
    await api.withdraw({ verificationId: (await approvalOf(b.userId)).id, reason: "evidence_not_theirs" })
    const submittedName = `Lagos Pictures ${tag()}`
    await expect(b.api.booker.professionalVerification.submit({ method: "cac", reference: "RC123456", submittedName }))
      .resolves.toMatchObject({ state: "pending", withdrawalReason: null })
    const entry = (await api.queue({})).entries.find((e) => e.submittedName === submittedName)!
    expect(entry.previousWithdrawal).toEqual({ reason: "evidence_not_theirs", withdrawnAt: expect.any(String) })
    await api.review({ verificationId: entry.id, decision: "approve" })
    await b.api.role.publish({ roleId: b.ids[0]! })
    expect(await publishedOf(b.ids)).toEqual(b.ids)
  })

  it("lists verified and withdrawn bookers, and finds one by name, company or email", async () => {
    const w = await world()
    const b = await publishRoles(w, [{ name: "Listed" }])
    const key = tag()
    await db.update(verifications).set({ submittedName: `Name_${key}` }).where(eq(verifications.userId, b.userId))
    await db.update(schema.bookerProfiles).set({ companyName: `Company ${key}` }).where(eq(schema.bookerProfiles.userId, b.userId))
    await db.update(schema.users).set({ email: `mail-${key}@studio.example` }).where(eq(schema.users.id, b.userId))
    const { api } = await newAdmin()
    const { id } = await approvalOf(b.userId)
    for (const query of [`name_${key}`, `Company ${key}`, `mail-${key}@studio.example`]) {
      const { entries } = await api.approvals({ view: "verified", query })
      expect(entries).toEqual([expect.objectContaining({ id, publishedRoles: 1, withdrawal: null })])
    }
    // An underscore is a character here, not a wildcard.
    expect((await api.approvals({ view: "verified", query: `Company_${key}` })).entries).toEqual([])
    expect((await api.approvals({ view: "withdrawn", query: key })).entries).toEqual([])

    await api.withdraw({ verificationId: id, reason: "misconduct" })
    expect((await api.approvals({ view: "verified", query: key })).entries).toEqual([])
    expect((await api.approvals({ view: "withdrawn", query: key })).entries).toEqual([
      expect.objectContaining({
        id, publishedRoles: 0,
        withdrawal: { reason: "misconduct", withdrawnAt: expect.any(String), withdrawnBy: expect.any(String) },
      }),
    ])
  })

  it("is for admins only", async () => {
    const b = await booker(await world(), "withdrawal-not-admin")
    const { id: verificationId } = await approvalOf(b.userId)
    await expect(b.api.admin.verification.withdraw({ verificationId, reason: "misconduct" }))
      .rejects.toMatchObject({ code: "FORBIDDEN" })
    await expect(b.api.admin.verification.approvals({ view: "verified" })).rejects.toMatchObject({ code: "FORBIDDEN" })
  })
})
