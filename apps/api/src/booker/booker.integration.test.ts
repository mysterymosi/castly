import { randomUUID } from "node:crypto"

import { schema } from "@workspace/db"
import { and, eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { deleteAuthUser, seedAuthUser } from "../test/seed-auth-user.js"
import { createContext } from "../trpc/context.js"
import { appRouter } from "../trpc/router.js"

const adult = "1990-01-01"
const seededUserIds: string[] = []
const createdCityIds: string[] = []

/** A caller built from a real request, so any header a client could send is in play. */
function caller(userId: string, headers: Record<string, string> = {}) {
  const request = new Request("http://api.test/trpc", {
    headers: { authorization: "Bearer test-token", "x-forwarded-for": "203.0.113.93", ...headers },
  })
  return appRouter.createCaller({
    ...createContext(request),
    verifyAccessToken: async () => ({ userId }),
  })
}

async function newUser(label: string) {
  const userId = await seedAuthUser(label, adult)
  seededUserIds.push(userId)
  return userId
}

async function createCity(name: string) {
  const [city] = await db
    .insert(schema.cities)
    .values({ slug: `booker-${name.toLowerCase()}-${randomUUID().slice(0, 8)}`, name })
    .returning({ id: schema.cities.id })
  if (!city) throw new Error("city insert failed")
  createdCityIds.push(city.id)
  return city.id
}

describe("booker profile", () => {
  afterEach(async () => {
    while (seededUserIds.length > 0) {
      const id = seededUserIds.pop()
      if (id) await deleteAuthUser(id)
    }
    while (createdCityIds.length > 0) {
      const id = createdCityIds.pop()
      if (id) await db.delete(schema.cities).where(eq(schema.cities.id, id))
    }
  })

  it("refuses booker procedures without the user_modes row, whatever the client claims", async () => {
    const userId = await newUser("booker-no-mode")
    const spoofed = caller(userId, { mode: "booker", "x-mode": "booker", "x-castly-mode": "booker" })
    await expect(spoofed.booker.getProfile()).rejects.toMatchObject({ code: "FORBIDDEN" })

    // A talent is not a booker either.
    await spoofed.auth.enableMode({ mode: "talent" })
    await expect(spoofed.booker.getProfile()).rejects.toMatchObject({ code: "FORBIDDEN" })
  })

  it("persists casting director + Lagos after booker mode is enabled", async () => {
    const userId = await newUser("booker-setup")
    const lagos = await createCity("Lagos")
    const api = caller(userId)
    await api.auth.enableMode({ mode: "booker" })

    const empty = await api.booker.getProfile()
    expect(empty.profile).toBeNull()
    expect(empty.cities.map((c) => c.id)).toContain(lagos)

    const saved = await api.booker.updateProfile({
      vertical: "casting_director",
      companyName: "  ",
      cityId: lagos,
      typicalProjectTypes: ["film", "commercial"],
    })
    expect(saved.profile).toMatchObject({
      userId,
      vertical: "casting_director",
      companyName: null,
      cityId: lagos,
      cityName: "Lagos",
      typicalProjectTypes: ["film", "commercial"],
      verificationTier: "phone",
      verificationRequestedAt: null,
    })

    // Read back in a fresh request: it persisted.
    const reread = await caller(userId).booker.getProfile()
    expect(reread.profile).toEqual(saved.profile)

    const edited = await api.booker.updateProfile({
      vertical: "producer",
      companyName: "Lagoon Pictures",
      cityId: lagos,
      typicalProjectTypes: ["tv"],
    })
    expect(edited.profile).toMatchObject({
      vertical: "producer",
      companyName: "Lagoon Pictures",
      typicalProjectTypes: ["tv"],
    })
  })

  it("rejects an unknown city and an empty project-type list", async () => {
    const userId = await newUser("booker-invalid")
    const api = caller(userId)
    await api.auth.enableMode({ mode: "booker" })
    const lagos = await createCity("Lagos")

    await expect(
      api.booker.updateProfile({
        vertical: "director",
        companyName: null,
        cityId: randomUUID(),
        typicalProjectTypes: ["music_video"],
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" })
    await expect(
      api.booker.updateProfile({
        vertical: "director",
        companyName: null,
        cityId: lagos,
        typicalProjectTypes: [],
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" })
  })

  it("records a verification request once without changing the tier", async () => {
    const userId = await newUser("booker-verify")
    const lagos = await createCity("Lagos")
    const api = caller(userId)
    await api.auth.enableMode({ mode: "booker" })

    await expect(api.booker.submitVerification()).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    })

    await api.booker.updateProfile({
      vertical: "brand_or_agency",
      companyName: "Bright Ads",
      cityId: lagos,
      typicalProjectTypes: ["campaign"],
    })
    const first = await api.booker.submitVerification()
    expect(first.profile?.verificationRequestedAt).toBeTruthy()
    expect(first.profile?.verificationTier).toBe("phone")
    expect(first.profile?.professionalVerificationPending).toBe(true)

    const again = await api.booker.submitVerification()
    expect(again.profile?.verificationRequestedAt).toBe(first.profile?.verificationRequestedAt)
    const rows = await db.select().from(schema.verifications).where(eq(schema.verifications.userId, userId))
    expect(rows).toMatchObject([{ tier: "professional", status: "pending", provider: null, providerRef: null }])
    expect(rows[0]?.createdAt.toISOString()).toBe(first.profile?.verificationRequestedAt)
  })

  it("does not re-queue approved or pending bookers, and re-queues with a fresh time after rejection", async () => {
    const userId = await newUser("verification-resubmit")
    const lagos = await createCity("Lagos")
    const api = caller(userId)
    await api.auth.enableMode({ mode: "booker" })
    await api.booker.updateProfile({
      vertical: "brand_or_agency", companyName: "Bright Ads", cityId: lagos, typicalProjectTypes: ["campaign"],
    })
    const professional = () => db.select().from(schema.verifications).where(and(
      eq(schema.verifications.userId, userId), eq(schema.verifications.tier, "professional"),
    ))
    const first = await api.booker.submitVerification()
    const [request] = await professional()
    if (!request) throw new Error("expected a pending request")

    // A method is selected, so the request no longer has a null provider; a repeat must not add a row.
    await db.update(schema.verifications)
      .set({ provider: "cac", providerRef: "rc-123456" })
      .where(eq(schema.verifications.id, request.id))
    await Promise.all([api.booker.submitVerification(), api.booker.submitVerification()])
    expect(await professional()).toHaveLength(1)

    // Approved bookers do not return to the queue.
    await db.update(schema.verifications)
      .set({ status: "approved", reviewedAt: new Date() })
      .where(eq(schema.verifications.id, request.id))
    const approved = await api.booker.submitVerification()
    expect(approved.profile).toMatchObject({
      verificationTier: "professional", professionalVerificationPending: false,
    })
    expect(await professional()).toHaveLength(1)

    // After a rejection the booker can ask again; the new row is dated now, not at the first request.
    await db.update(schema.verifications)
      .set({ status: "rejected", reviewedAt: new Date() })
      .where(eq(schema.verifications.id, request.id))
    const retried = await api.booker.submitVerification()
    expect(retried.profile?.verificationRequestedAt).toBe(first.profile?.verificationRequestedAt)
    const rows = await professional()
    expect(rows).toHaveLength(2)
    const fresh = rows.find((row) => row.id !== request.id)
    expect(fresh).toMatchObject({ status: "pending", provider: null, providerRef: null })
    expect(fresh!.createdAt.getTime()).toBeGreaterThan(request.createdAt.getTime())

    await db.update(schema.verifications)
      .set({ provider: "production_history", status: "approved", expiresAt: new Date(0) })
      .where(eq(schema.verifications.id, fresh!.id))
    const renewed = await api.booker.submitVerification()
    expect(renewed.profile).toMatchObject({
      verificationTier: "phone", professionalVerificationPending: true,
    })
    expect(await professional()).toHaveLength(3)
  })

  it("accepts verification references and rejects document locations and tier mismatches", async () => {
    const userId = await newUser("verification-references")
    const insertIdReview = (providerRef: string) => db.insert(schema.verifications).values({
      userId, tier: "id", provider: "smile_id", providerRef, status: "approved",
    })
    await insertIdReview("smile-job_42")
    for (const reference of [
      "https://storage.example/selfie.png", "data:image/png;base64,AAAA", "a".repeat(97),
    ]) {
      await expect(insertIdReview(reference)).rejects.toMatchObject({ cause: { code: "23514" } })
    }
    await expect(db.insert(schema.verifications).values({
      userId, tier: "professional", provider: "smile_id", providerRef: "another-job",
    })).rejects.toMatchObject({ cause: { code: "23514" } })
  })

  it("scopes provider references to the user and lets manual methods omit one", async () => {
    const first = await newUser("verification-scope-a")
    const second = await newUser("verification-scope-b")
    const cac = (userId: string, providerRef: string | null) => db.insert(schema.verifications).values({
      userId, tier: "professional", provider: "cac", providerRef,
    })
    // Two people at one company can share a registration number; the same person cannot repeat it.
    await cac(first, "rc-777001")
    await cac(second, "rc-777001")
    await expect(cac(first, "rc-777001")).rejects.toMatchObject({ cause: { code: "23505" } })
    // An automated provider must supply a reference.
    await expect(cac(first, null)).rejects.toMatchObject({ cause: { code: "23514" } })

    // Manual review has no external reference, and a document location is still refused.
    const manual = (providerRef: string | null) => db.insert(schema.verifications).values({
      userId: second, tier: "professional", provider: "production_history", providerRef,
    })
    await manual(null)
    await manual(null)
    await expect(manual("https://example.com/credits.pdf")).rejects.toMatchObject({ cause: { code: "23514" } })
  })
})
