import { schema } from "@workspace/db"
import { eq } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { booker, cleanupDeckFixtures, liveTalent, role, world } from "../test/deck-fixtures.js"

afterEach(cleanupDeckFixtures)

async function shortlist(bookerId: string, roleId: string, talentIds: string[]) {
  const [row] = await db
    .insert(schema.shortlists)
    .values({ bookerId, roleId, name: "Lead" })
    .returning({ id: schema.shortlists.id })
  await db.insert(schema.shortlistEntries).values(talentIds.map((talentId) => ({ shortlistId: row!.id, talentId })))
  return row!.id
}

async function match(bookerId: string, talentId: string, roleId: string) {
  const [interest] = await db
    .insert(schema.interests)
    .values({
      bookerId,
      talentId,
      roleId,
      status: "accepted",
      respondedAt: new Date(),
      expiresAt: new Date(Date.now() + 86_400_000),
    })
    .returning({ id: schema.interests.id })
  await db.insert(schema.matches).values({ interestId: interest!.id, bookerId, talentId, roleId })
}

describe("project stats", () => {
  it("counts shortlisted talents and matches per role and per project, with the earliest shoot", async () => {
    const w = await world()
    const { userId, api } = await booker(w, "stats-booker")
    const [amaka, ngozi, funke] = [
      await liveTalent(w, "stats-amaka"),
      await liveTalent(w, "stats-ngozi"),
      await liveTalent(w, "stats-funke"),
    ]
    const leadId = await role(userId)
    const [lead] = await db.select().from(schema.roles).where(eq(schema.roles.id, leadId))
    const projectId = lead!.projectId
    await db.update(schema.roles).set({ shootStartsOn: "2027-02-10" }).where(eq(schema.roles.id, leadId))
    const [support] = await db
      .insert(schema.roles)
      .values({ projectId, name: "Supporting", shootStartsOn: "2027-02-03" })
      .returning({ id: schema.roles.id })
    await db.insert(schema.roles).values({ projectId, name: "Narrator" })

    // Ngozi is on both shortlists: counted once for the project.
    const leadList = await shortlist(userId, leadId, [amaka!, ngozi!, funke!])
    await shortlist(userId, support!.id, [ngozi!])
    await match(userId, amaka!, leadId)
    await match(userId, ngozi!, leadId)

    const detail = await api.project.get({ projectId })
    expect(detail).toMatchObject({
      shortlistedCount: 3,
      matchCount: 2,
      shootStartsOn: "2027-02-03",
    })
    const byName = Object.fromEntries(detail.roles.map((r) => [r.name, r]))
    expect(byName.Lead).toMatchObject({ shortlistId: leadList, shortlistedCount: 3, matchCount: 2 })
    expect(byName.Supporting).toMatchObject({ shortlistedCount: 1, matchCount: 0 })
    expect(byName.Narrator).toMatchObject({ shortlistId: null, shortlistedCount: 0, matchCount: 0 })

    const { projects } = await api.project.list()
    expect(projects.find((p) => p.id === projectId)).toMatchObject({
      roleCount: 3,
      shortlistedCount: 3,
      matchCount: 2,
      shootStartsOn: "2027-02-03",
    })
  })
})
