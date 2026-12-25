import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AuthRejected, supabaseAuth } from "./supabase.js"

function supabaseAnswers(status: number, body: unknown = {}) {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) =>
    status === 204 ? new Response(null, { status }) : Response.json(body, { status }))
  vi.stubGlobal("fetch", fetch)
  return fetch
}

beforeEach(() => {
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret")
  vi.stubEnv("SUPABASE_URL", "http://supabase.test")
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("supabaseAuth.refresh", () => {
  it("rejects a refresh token Supabase refuses", async () => {
    supabaseAnswers(400, { error_code: "refresh_token_not_found" })
    await expect(supabaseAuth.refresh("r")).rejects.toBeInstanceOf(AuthRejected)
  })

  it.each([401, 404])("does not blame the user when our own setup is wrong (%i)", async (status) => {
    supabaseAnswers(status, { message: "Invalid API key" })
    await expect(supabaseAuth.refresh("r")).rejects.not.toBeInstanceOf(AuthRejected)
  })
})

describe("supabaseAuth.signOut", () => {
  it("ends only the session the token belongs to", async () => {
    const fetch = supabaseAnswers(204)
    await supabaseAuth.signOut("user-token")
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe("http://supabase.test/auth/v1/logout?scope=local")
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer user-token")
    expect(new Headers(init?.headers).get("apikey")).toBe("secret")
  })

  it("accepts a session that is already over", async () => {
    supabaseAnswers(403, { error_code: "session_not_found" })
    await expect(supabaseAuth.signOut("user-token")).resolves.toBeUndefined()
  })

  it("fails when Supabase does", async () => {
    supabaseAnswers(500)
    await expect(supabaseAuth.signOut("user-token")).rejects.toThrow()
  })
})
