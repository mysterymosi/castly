import type { Me } from "@workspace/schema"
import { beforeEach, describe, expect, it, vi } from "vitest"

const disk = vi.hoisted(() => new Map<string, string>())

vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => disk.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void disk.set(key, value),
  deleteItemAsync: async (key: string) => void disk.delete(key),
}))
vi.mock("react-native", () => ({ Platform: { OS: "ios" }, TurboModuleRegistry: undefined }))
vi.mock("expo-constants", () => ({ default: { expoConfig: null } }))

const HOUR = 3600_000
const me: Me = {
  id: "4b0e6a0e-3c43-4a53-9c0f-0d6a3b1f2c11",
  email: "ada@example.com",
  phone: null,
  dateOfBirth: null,
  modes: ["talent"],
  lastActiveMode: "talent",
}

/** The API as the app sees it: one valid access token, one valid refresh token, rotated on use. */
const server = {
  access: "a1",
  refresh: "r1",
  offline: false,
  authDown: false,
  refreshes: 0,
  tokensSeen: [] as (string | null)[],
  signedOut: [] as (string | null)[],
}

const ok = (data: unknown) => ({ result: { data } })
const fail = (code: string, httpStatus: number) => ({
  error: { message: code, code: -32000, data: { code, httpStatus } },
})

async function fakeFetch(input: unknown, init?: RequestInit) {
  if (server.offline) throw new TypeError("Network request failed")
  const url = new URL(String(input))
  const paths = url.pathname.replace("/trpc/", "").split(",")
  const token = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? null
  const body = init?.body ? String(init.body) : ""
  const answers = paths.map((path) => {
    if (path === "auth.refresh") {
      server.refreshes += 1
      if (server.authDown) return fail("INTERNAL_SERVER_ERROR", 500)
      if (!body.includes(`"${server.refresh}"`)) return fail("UNAUTHORIZED", 401)
      const next = server.refreshes + 1
      server.access = `a${next}`
      server.refresh = `r${next}`
      return ok({ accessToken: server.access, refreshToken: server.refresh, expiresIn: 3600 })
    }
    if (path === "auth.signOut") {
      server.signedOut.push(token)
      return ok({ ok: true })
    }
    server.tokensSeen.push(token)
    return token === server.access ? ok(me) : fail("UNAUTHORIZED", 401)
  })
  const batch = url.searchParams.has("batch")
  return new Response(JSON.stringify(batch ? answers : answers[0]), {
    status: answers.some((answer) => "error" in answer) ? 401 : 200,
    headers: { "content-type": "application/json" },
  })
}

/** A fresh launch: module state is gone, the keychain is not. */
async function launch() {
  vi.resetModules()
  const session = await import("./session")
  const { authApi } = await import("./client")
  return { ...session, authApi }
}

const signIn = (app: Awaited<ReturnType<typeof launch>>) =>
  app.saveSession({ accessToken: "a1", refreshToken: "r1", expiresIn: 3600 })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-01-01T00:00:00Z") })
  vi.stubGlobal("fetch", fakeFetch)
  disk.clear()
  Object.assign(server, {
    access: "a1", refresh: "r1", offline: false, authDown: false, refreshes: 0, tokensSeen: [], signedOut: [],
  })
})

const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

describe("launching the app", () => {
  it("opens as the last known user when offline, then works again online", async () => {
    const first = await launch()
    await signIn(first)
    await first.currentUser()

    server.offline = true
    later(2 * HOUR)
    const second = await launch()
    expect(await second.currentUser()).toEqual({ me, verified: false })

    server.offline = false
    expect(await second.currentUser()).toEqual({ me, verified: true })
  })

  it("stays signed in when only the auth service is down", async () => {
    const first = await launch()
    await signIn(first)
    await first.currentUser()

    server.authDown = true
    server.access = "expired-for-everyone"
    later(2 * HOUR)
    expect(await (await launch()).currentUser()).toEqual({ me, verified: false })

    server.authDown = false
    expect(await (await launch()).currentUser()).toEqual({ me, verified: true })
  })

  it("keeps the session when offline with no cached user yet", async () => {
    await signIn(await launch())
    server.offline = true
    await expect((await launch()).currentUser()).rejects.toThrow()

    server.offline = false
    expect(await (await launch()).currentUser()).toEqual({ me, verified: true })
  })

  it("signs out when the server rejects the refresh token", async () => {
    await signIn(await launch())
    server.refresh = "revoked"
    later(2 * HOUR)
    expect(await (await launch()).currentUser()).toBeNull()
    expect([...disk.keys()]).toEqual([])
  })

  it("renews when the server rejects a token the device clock thinks is fresh", async () => {
    await signIn(await launch())
    server.access = "a-other"
    expect(await (await launch()).currentUser()).toEqual({ me, verified: true })
  })
})

describe("keeping the app open", () => {
  it("renews an expired access token before an ordinary call", async () => {
    const app = await launch()
    await signIn(app)
    later(2 * HOUR)
    expect(await app.authApi.me()).toEqual(me)
    expect(server.tokensSeen).toEqual(["a2"])
  })

  it("spends the refresh token once for simultaneous calls", async () => {
    const app = await launch()
    await signIn(app)
    later(2 * HOUR)
    const first = app.authApi.me()
    await Promise.resolve()
    await Promise.all([first, app.authApi.me(), app.getRealtimeAccessToken()])
    expect(server.refreshes).toBe(1)
  })

  it("does not renew a token that is still fresh", async () => {
    const app = await launch()
    await signIn(app)
    await app.authApi.me()
    expect(server.refreshes).toBe(0)
  })

  it("announces the end of the session when renewal is rejected", async () => {
    const app = await launch()
    await signIn(app)
    const ended = vi.fn()
    app.onSessionEnded(ended)
    server.refresh = "revoked"
    later(2 * HOUR)
    await expect(app.authApi.me()).rejects.toThrow()
    expect(ended).toHaveBeenCalledTimes(1)
    expect([...disk.keys()]).toEqual([])
  })

  it("does not end the session when renewal fails offline", async () => {
    const app = await launch()
    await signIn(app)
    const ended = vi.fn()
    app.onSessionEnded(ended)
    server.offline = true
    later(2 * HOUR)
    await expect(app.authApi.me()).rejects.toThrow()
    expect(ended).not.toHaveBeenCalled()

    server.offline = false
    expect(await app.authApi.me()).toEqual(me)
  })

  it("does not restore a session signed out during renewal", async () => {
    const app = await launch()
    await signIn(app)
    later(2 * HOUR)
    const call = app.authApi.me().catch(() => {})
    await app.clearSession()
    await call
    expect([...disk.keys()]).toEqual([])
  })
})

describe("signing out", () => {
  it("ends the session on the server with a live token, then forgets it", async () => {
    const app = await launch()
    await signIn(app)
    later(2 * HOUR)
    await app.signOutSession()
    expect(server.signedOut).toEqual(["a2"])
    expect([...disk.keys()]).toEqual([])
  })

  it("still signs out on the device when offline", async () => {
    const app = await launch()
    await signIn(app)
    server.offline = true
    await app.signOutSession()
    expect([...disk.keys()]).toEqual([])
  })
})
