import fc from "fast-check"
import { describe, expect, it } from "vitest"

import { checkAttributeFilters, type FilterAttributeTier } from "./sensitive-filter-guard.js"

const tiers: Record<string, FilterAttributeTier> = {
  height_cm: "standard",
  complexion: "sensitive",
  gender: "sensitive",
}

describe("checkAttributeFilters", () => {
  it("passes standard keys with no role", () => {
    expect(checkAttributeFilters(["height_cm"], tiers, null)).toEqual({
      ok: true,
      standard: ["height_cm"],
      sensitive: [],
    })
  })

  it("rejects sensitive keys without an active role", () => {
    expect(checkAttributeFilters(["height_cm", "complexion"], tiers, null)).toEqual({
      ok: false,
      reason: "sensitive_requires_brief",
      keys: ["complexion"],
    })
  })

  it("rejects sensitive keys on a role without a brief, including a blank one", () => {
    for (const brief of [null, "   "]) {
      expect(checkAttributeFilters(["gender"], tiers, { brief, projectStatus: "active" })).toMatchObject({
        ok: false,
        reason: "sensitive_requires_brief",
      })
    }
  })

  it("allows sensitive keys on a briefed role, reporting them apart from standard ones", () => {
    expect(
      checkAttributeFilters(["complexion", "height_cm"], tiers, { brief: "Lead, Lagos drama", projectStatus: "active" }),
    ).toEqual({ ok: true, standard: ["height_cm"], sensitive: ["complexion"] })
  })

  it("rejects a sensitive filter on an archived role with a brief", () => {
    expect(checkAttributeFilters(["gender"], tiers, { brief: "Lead, Lagos drama", projectStatus: "archived" }))
      .toMatchObject({ ok: false, reason: "sensitive_requires_brief" })
  })

  it("rejects keys with no active definition before anything else", () => {
    expect(checkAttributeFilters(["shoe_colour", "complexion"], tiers, null)).toEqual({
      ok: false,
      reason: "unknown_attribute",
      keys: ["shoe_colour"],
    })
  })

  it("never places an arbitrary sensitive key in the hard-filter set", () => {
    const key = fc.stringMatching(/^[a-z][a-z0-9_]{0,30}$/)
    fc.assert(fc.property(fc.uniqueArray(key, { maxLength: 20 }), (sensitiveKeys) => {
      const tiers = Object.fromEntries(sensitiveKeys.map((name) => [name, "sensitive" as const]))
      const result = checkAttributeFilters(sensitiveKeys, tiers, { brief: "Lead", projectStatus: "active" })
      expect(result).toEqual({ ok: true, sensitive: sensitiveKeys, standard: [] })
    }))
  })
})
