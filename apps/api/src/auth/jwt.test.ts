import { describe, expect, it } from "vitest"

import { signedInAt } from "./jwt.js"

describe("signedInAt", () => {
  it("is when the session began, not when the token was issued", () => {
    expect(signedInAt({ iat: 2000, amr: [{ method: "otp", timestamp: 1000 }] })).toEqual(new Date(1000_000))
  })

  it("uses the first sign-in when a later step was added", () => {
    const amr = [{ method: "totp", timestamp: 1500 }, { method: "otp", timestamp: 1000 }]
    expect(signedInAt({ amr })).toEqual(new Date(1000_000))
  })

  it.each([[undefined], [[]], ["otp"], [["otp"]], [[{ method: "otp" }]]])("is unknown for amr %j", (amr) => {
    expect(signedInAt({ iat: 2000, amr })).toBeUndefined()
  })
})
