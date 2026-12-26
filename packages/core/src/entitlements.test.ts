import fc from "fast-check"
import { describe, expect, it } from "vitest"

import { DEFAULT_RANKING_WEIGHTS, scoreCandidate, type DeckCandidate, type ScoringContext } from "./deck.js"
import { can, isNeverSold, PLANS } from "./entitlements.js"

/**
 * PRD §7.4 and §3.3: raising a hand is never sellable, because that charges talent to be
 * considered for a specific job. If a plan or feature makes this file fail, change the plan. Do
 * not weaken these tests: lifting the rule is a product decision, and it starts in the PRD.
 */
describe("raising a hand is never sold", () => {
  it("refuses extra and boosted raises even when a plan grants them", () => {
    const plans = {
      pro: { extra_raises: 10, extra_open_role_raises: true, boosted_raises: true, portfolio_analytics: true },
    }
    const user = { plan: "pro" }
    expect(can(user, "extra_open_role_raises", plans)).toBe(false)
    expect(can(user, "boosted_raises", plans)).toBe(false)
    expect(can(user, "extra_raises", plans)).toBe(false)
    // The plan itself works, so the refusals above are the rule and not a dead lookup.
    expect(can(user, "portfolio_analytics", plans)).toBe(true)
  })

  it("refuses the same perk under another name", () => {
    for (const name of ["unlimited_raises", "raiseWeeklyCap", "raised_hand_boost", "extraHands", "priority_open_roles", "OPEN_ROLE_ALERTS_FIRST"]) {
      expect(isNeverSold(name), name).toBe(true)
      expect(can({ plan: "pro" }, name, { pro: { [name]: true } }), name).toBe(false)
    }
    // What M10 plans to sell, and a near miss, stay sellable.
    for (const name of [
      "see_who_viewed_you", "priority_boost", "full_studio_templates", "portfolio_analytics",
      "extra_media", "custom_vanity_slug", "unlimited_undo", "remove_public_branding", "custom_handle",
    ]) {
      expect(isNeverSold(name), name).toBe(false)
    }
  })

  it("has no real plan that lists one", () => {
    const listed = Object.entries(PLANS).flatMap(([plan, grants]) =>
      Object.keys(grants).filter(isNeverSold).map((feature) => `${plan}: ${feature}`))
    expect(listed).toEqual([])
  })

  it("keeps paid placement and raised hands apart: neither changes what the other adds", () => {
    const context: ScoringContext = {
      weights: DEFAULT_RANKING_WEIGHTS,
      verticalWeights: {},
      booker: { cityId: null, region: null, country: "NG" },
      role: { briefed: false, requirements: [] },
    }
    const components = (raisedHand: boolean, boost: number) => {
      const candidate: DeckCandidate = {
        talentId: "t", categoryIds: [], cityId: null, region: null, country: "NG",
        qualityScore: 50, freshnessScore: 0, responsivenessScore: 0, attributes: {}, agencyId: null,
        impressions7d: 0, lifetimeImpressions: 0, raisedHand, boost,
      }
      return scoreCandidate(candidate, context).components
    }
    fc.assert(
      fc.property(fc.double({ min: 0, max: 100, noNaN: true }), (boost) => {
        expect(components(true, boost).raisedHand).toBe(components(true, 0).raisedHand)
        expect(components(true, boost).boost).toBe(components(false, boost).boost)
      }),
    )
  })
})

describe("can", () => {
  it("grants only what the user's plan lists and switches on", () => {
    const plans = { pro: { extra_media: 20, unlimited_undo: true, custom_vanity_slug: false, portfolio_analytics: 0 } }
    expect(can({ plan: "pro" }, "extra_media", plans)).toBe(true)
    expect(can({ plan: "pro" }, "unlimited_undo", plans)).toBe(true)
    expect(can({ plan: "pro" }, "custom_vanity_slug", plans)).toBe(false)
    expect(can({ plan: "pro" }, "portfolio_analytics", plans)).toBe(false)
    expect(can({ plan: "pro" }, "see_who_viewed_you", plans)).toBe(false)
    expect(can({ plan: null }, "unlimited_undo", plans)).toBe(false)
    expect(can({ plan: "toString" }, "length", plans)).toBe(false)
  })
})
