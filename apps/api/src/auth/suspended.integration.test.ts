import { eq } from "drizzle-orm"
import { schema } from "@workspace/db"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { deleteAuthUser, seedAuthUser } from "../test/seed-auth-user.js"
import { appRouter } from "../trpc/router.js"

const email = "middleware-suspended@example.com"
let userId: string
let signedOut: string[]

function api(authorization: string | null = "Bearer access") {
  const session = async () => ({
    accessToken: "new-access", refreshToken: "new-refresh", expiresIn: 3600, userId, email,
  })
  return appRouter.createCaller({
    db,
    ip: "203.0.113.90",
    requestId: "suspended-test",
    authorization,
    auth: {
      requestOtp: async () => {},
      verifyOtp: session,
      refresh: session,
      signOut: async (token) => void signedOut.push(token),
    },
    verifyAccessToken: async () => ({ userId }),
  })
}

const setStatus = (status: "active" | "suspended" | "deleted") =>
  db.update(schema.users).set({ status }).where(eq(schema.users.id, userId))

beforeEach(async () => {
  signedOut = []
  userId = await seedAuthUser("suspended", "1990-01-01")
})
afterEach(() => deleteAuthUser(userId))

describe.each(["suspended", "deleted"] as const)("a %s account", (status) => {
  beforeEach(() => setStatus(status))

  it("cannot call the API with a token it already holds", async () => {
    await expect(api().access.authedPing()).rejects.toMatchObject({ code: "UNAUTHORIZED" })
  })

  it("cannot renew its session, and the renewed one is ended", async () => {
    await expect(api().auth.refresh({ refreshToken: "r" })).rejects.toMatchObject({ code: "UNAUTHORIZED" })
    expect(signedOut).toEqual(["new-access"])
  })

  it("cannot sign in, and the new session is ended", async () => {
    await expect(api(null).auth.verifyOtp({ email, token: "123456" })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    })
    expect(signedOut).toEqual(["new-access"])
  })

  it("can still sign out", async () => {
    await expect(api().auth.signOut()).resolves.toEqual({ ok: true })
    expect(signedOut).toEqual(["access"])
  })
})

describe("an active account", () => {
  it("calls, renews and signs in as before", async () => {
    await expect(api().access.authedPing()).resolves.toEqual({ ok: true })
    await expect(api().auth.refresh({ refreshToken: "r" })).resolves.toMatchObject({ accessToken: "new-access" })
    await expect(api(null).auth.verifyOtp({ email, token: "123456" })).resolves.toMatchObject({
      accessToken: "new-access",
    })
    expect(signedOut).toEqual([])
  })

  it("has nothing to end when signing out without a token", async () => {
    await expect(api(null).auth.signOut()).resolves.toEqual({ ok: true })
    expect(signedOut).toEqual([])
  })
})
