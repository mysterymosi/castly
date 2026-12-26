import { schema } from "@workspace/db"
import { eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { publishRoles, talentIn } from "../test/board-fixtures.js"
import { cleanupDeckFixtures, queue, world } from "../test/deck-fixtures.js"
import { generateCandidates, resolveCandidateScope } from "./candidates.js"
import { startDeck } from "./session.js"

const SEED = 7
const hand = expect.objectContaining({ code: "raisedHand" })

describe("a raised hand in the deck", () => {
  afterEach(cleanupDeckFixtures)

  it("lifts the talent above equals for that role, and nowhere else", async () => {
    const w = await world()
    const { userId: bookerId, api, ids } = await publishRoles(w, [{ name: "Lead" }, { name: "Support" }])
    const [lead, support] = ids as [string, string]
    const talents = [await talentIn(w), await talentIn(w), await talentIn(w), await talentIn(w)]
    // One seed throughout, so only the raised hand can change the order.
    const deck = async (roleId: string | null) => {
      const session = await startDeck(db, bookerId, { roleId, goalCount: null, filters: w.filters }, SEED)
      return queue(session.sessionId)
    }

    const before = await deck(lead)
    expect(before).toHaveLength(4)
    expect(new Set(before.map((row) => row.score)).size, "the pool starts equal").toBe(1)
    const supportBefore = await deck(support)
    const noRoleBefore = await deck(null)

    const last = before.at(-1)!.talentId
    await talents.find((t) => t.userId === last)!.api.openRole.raiseHand({ roleId: lead })

    const after = await deck(lead)
    expect(after[0]!.talentId).toBe(last)
    expect(after[0]!.reasons).toContainEqual({ code: "raisedHand", contribution: 0.3 })
    expect(Number(after[0]!.score) - Number(after[1]!.score)).toBeCloseTo(0.3)
    for (const row of after.slice(1)) expect(row.reasons).not.toContainEqual(hand)

    const order = (rows: { talentId: string; score: string }[]) => rows.map((row) => [row.talentId, row.score])
    expect(order(await deck(support))).toEqual(order(supportBefore))
    expect(order(await deck(null))).toEqual(order(noRoleBefore))

    // The booker sees why on the card.
    const { sessionId } = await api.deck.start({ roleId: lead })
    const { cards } = await api.deck.next({ sessionId })
    expect(cards[0]!.talent.profile.userId).toBe(last)
    expect(cards[0]!.reasonText).toMatch(/^Raised a hand for this role/)
  })

  it("puts raised hands first in the candidate query, so its row limit can't drop them", async () => {
    const w = await world()
    const { userId: bookerId, ids } = await publishRoles(w, [{ name: "Lead" }])
    await talentIn(w)
    const raiser = await talentIn(w)
    await db.update(schema.talentSearch).set({ qualityScore: "5" }).where(eq(schema.talentSearch.talentId, raiser.userId))
    await raiser.api.openRole.raiseHand({ roleId: ids[0]! })

    const candidates = async (roleId: string | null) =>
      (await generateCandidates(db, await resolveCandidateScope(db, bookerId, roleId, w.filters, SEED)))
        .map((c) => [c.talentId === raiser.userId, c.raisedHand])
    expect(await candidates(ids[0]!)).toEqual([[true, true], [false, false]])
    expect(await candidates(null)).toEqual([[false, false], [true, false]])
  })
})
