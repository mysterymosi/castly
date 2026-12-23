import { TRPCError } from "@trpc/server"
import { eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"
import { schema } from "@workspace/db"

import { db } from "../db.js"
import { deleteAuthUser, seedAuthUser } from "../test/seed-auth-user.js"
import { createContext } from "../trpc/context.js"
import { appRouter } from "../trpc/router.js"

function caller(userId: string) {
  const request = new Request("http://api.test/trpc", {
    headers: { authorization: "Bearer test-token", "x-forwarded-for": "203.0.113.98" },
  })
  return appRouter.createCaller({ ...createContext(request), verifyAccessToken: async () => ({ userId }) })
}

describe("last active mode", () => {
  const seededUserIds: string[] = []

  afterEach(async () => {
    while (seededUserIds.length > 0) {
      const id = seededUserIds.pop()
      if (id) await deleteAuthUser(id)
    }
  })

  async function newUser(label: string) {
    const id = await seedAuthUser(`active-mode-${label}-${Date.now()}`, "1990-01-01")
    seededUserIds.push(id)
    return id
  }

  it("is null until a mode is chosen", async () => {
    const api = caller(await newUser("fresh"))
    expect((await api.auth.me()).lastActiveMode).toBeNull()
  })

  it("follows the mode just turned on", async () => {
    const api = caller(await newUser("enable"))
    await api.auth.enableMode({ mode: "talent" })
    expect((await api.auth.me()).lastActiveMode).toBe("talent")
    await api.auth.enableMode({ mode: "booker" })
    expect((await api.auth.me()).lastActiveMode).toBe("booker")
  })

  it("records a switch between modes the account has on", async () => {
    const api = caller(await newUser("switch"))
    await api.auth.enableMode({ mode: "talent" })
    await api.auth.enableMode({ mode: "booker" })
    await api.auth.setActiveMode({ mode: "talent" })
    expect((await api.auth.me()).lastActiveMode).toBe("talent")
  })

  it("refuses a mode the account doesn't have on, and keeps the last one", async () => {
    const api = caller(await newUser("off"))
    await api.auth.enableMode({ mode: "talent" })
    await expect(api.auth.setActiveMode({ mode: "booker" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    } satisfies Partial<TRPCError>)
    expect((await api.auth.me()).lastActiveMode).toBe("talent")
  })

  it("ignores a stored mode that is no longer on", async () => {
    const userId = await newUser("stale")
    const api = caller(userId)
    await api.auth.enableMode({ mode: "booker" })
    await db.delete(schema.userModes).where(eq(schema.userModes.userId, userId))
    expect((await api.auth.me()).lastActiveMode).toBeNull()
  })
})
