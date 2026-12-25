import { TRPCClientError } from "@trpc/client"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const refresh = vi.hoisted(() => vi.fn())
vi.mock("@/lib/api", () => ({ publicApi: { auth: { refresh: { mutate: refresh } } } }))

import { proxy } from "./proxy"

const HOUR = 3600
const start = new Date("2026-01-05T09:00:00Z").getTime()
const at = (seconds: number) => vi.setSystemTime(start + seconds * 1000)

/** A browser signed in at `start`, last used `seenAt` seconds later, with a live access token. */
function visit({ seenAt = 0, live = true, seen = true } = {}) {
  const now = Date.now() / 1000
  const cookies = {
    castly_admin_refresh: "r1",
    ...(live ? { castly_admin_access: "a1", castly_admin_expires: String(Math.floor(now) + HOUR) } : {}),
    ...(seen ? { castly_admin_seen: String(start / 1000 + seenAt) } : {}),
  }
  const cookie = Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join("; ")
  return proxy(new NextRequest("http://admin.test/verification", { headers: { cookie } }))
}

const refused = Object.assign(new TRPCClientError("no"), { data: { code: "UNAUTHORIZED" } })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: start })
  refresh.mockReset()
  refresh.mockResolvedValue({ accessToken: "a2", refreshToken: "r2", expiresIn: HOUR })
})

describe("the idle limit", () => {
  it("lets a session through just inside 12 hours, and restarts the clock", async () => {
    at(12 * HOUR - 1)
    const response = await visit()
    expect(response.headers.get("location")).toBeNull()
    expect(response.cookies.get("castly_admin_seen")).toMatchObject({
      value: String(start / 1000 + 12 * HOUR - 1), maxAge: 12 * HOUR, httpOnly: true,
    })
  })

  it("does not rewrite the refresh token when only the clock restarts", async () => {
    const response = await visit()
    expect(response.cookies.get("castly_admin_refresh")).toBeUndefined()
  })

  it.each([
    ["after 12 hours unused", { seenAt: 0 }],
    ["when the last use is unknown", { seen: false }],
  ])("signs out %s, without renewing", async (_name, options) => {
    at(12 * HOUR)
    const response = await visit({ ...options, live: false })
    expect(response.headers.get("location")).toBe("http://admin.test/sign-in?reason=expired")
    for (const name of ["access", "refresh", "expires", "seen"]) {
      expect(response.cookies.get(`castly_admin_${name}`)?.value).toBe("")
    }
    expect(refresh).not.toHaveBeenCalled()
  })
})

describe("renewing", () => {
  it("stores the new tokens and restarts the clock", async () => {
    const response = await visit({ live: false })
    expect(response.cookies.get("castly_admin_refresh")).toMatchObject({ value: "r2", maxAge: 7 * 24 * HOUR })
    expect(response.cookies.get("castly_admin_seen")?.value).toBe(String(start / 1000))
  })

  it("signs out when the API refuses", async () => {
    refresh.mockRejectedValue(refused)
    const response = await visit({ live: false })
    expect(response.headers.get("location")).toContain("/sign-in")
    expect(response.cookies.get("castly_admin_refresh")?.value).toBe("")
  })

  it("keeps the session through an outage", async () => {
    refresh.mockRejectedValue(new TRPCClientError("fetch failed"))
    const response = await visit({ live: false })
    expect(response.headers.get("location")).toBeNull()
    expect(response.cookies.get("castly_admin_refresh")).toBeUndefined()
  })
})
