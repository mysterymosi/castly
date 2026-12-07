import { schema } from "@workspace/db"
import { eq, inArray } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { booker, caller, cleanupDeckFixtures, newUser, role, seededUserIds, world } from "../test/deck-fixtures.js"

const audit = schema.sensitiveFilterAudit
const preference = { attributes: { complexion: { anyOf: ["deep", "medium"] } } }

async function projectOf(roleId: string) {
  const [row] = await db.select({ projectId: schema.roles.projectId }).from(schema.roles).where(eq(schema.roles.id, roleId))
  return row!.projectId
}

describe("admin.sensitiveAudit", () => {
  afterEach(async () => {
    await db.delete(audit).where(inArray(audit.bookerId, seededUserIds))
    await cleanupDeckFixtures()
  })

  it("scopes history to a booker and role and flags the same preference across projects", async () => {
    const w = await world()
    const { api, userId } = await booker(w, "sensitive-audit-owner")
    const other = await booker(w, "sensitive-audit-other")
    const actorId = await newUser("sensitive-audit-admin")
    await db.insert(schema.userModes).values({ userId: actorId, mode: "admin" })
    const ops = caller(actorId)
    const list = ops.admin.sensitiveAudit.list

    const brief = "Lead in a Lagos drama"
    const firstRole = await role(userId, { categoryId: w.categoryId, brief })
    const firstProject = await projectOf(firstRole)
    const [second] = await db.insert(schema.roles).values({
      projectId: firstProject, categoryId: w.categoryId, name: "Supporting role", brief,
    }).returning({ id: schema.roles.id })
    const thirdRole = await role(userId, { categoryId: w.categoryId, brief })
    const secondProject = await projectOf(thirdRole)
    const otherRole = await role(other.userId, { categoryId: w.categoryId, brief })

    for (const roleId of [firstRole, second!.id]) await api.search.query({ roleId, filters: preference })
    await other.api.search.query({ roleId: otherRole, filters: preference })
    await ops.admin.deck.run({ bookerId: userId, roleId: thirdRole, filters: preference })
    await expect(api.admin.sensitiveAudit.list({ bookerId: userId })).rejects.toMatchObject({ code: "FORBIDDEN" })

    const before = await list({ bookerId: userId })
    expect(before.entries).toHaveLength(3)
    expect(before.entries.every((entry) => entry.repeatedPreferences.length === 0)).toBe(true)
    expect(before.entries).toContainEqual(expect.objectContaining({ roleId: thirdRole, actorId, source: "admin.deck.run" }))
    expect(await list({ bookerId: userId, roleId: otherRole })).toEqual({ entries: [], nextCursor: null })

    // A draft the live count saw is not a use: still no flag.
    await api.search.count({ roleId: thirdRole, filters: preference })
    expect((await list({ roleId: firstRole })).entries[0]?.repeatedPreferences).toEqual([])
    // An older use outside the window doesn't count either.
    await db.insert(audit).values({
      bookerId: userId, roleId: crypto.randomUUID(), projectId: crypto.randomUUID(), source: "deck.start",
      attributes: { complexion: { anyOf: ["deep"] } }, resultCount: 1,
      createdAt: new Date(Date.now() - 2 * 365 * 86_400_000),
    })

    // Applying a different but overlapping list in another project flags only the shared choice.
    await api.search.query({ roleId: thirdRole, filters: { attributes: { complexion: { anyOf: ["light", "deep"] } } } })
    await db.delete(schema.projects).where(eq(schema.projects.id, secondProject))
    const flagged = [{ key: "complexion", projectCount: 2, choices: ["deep"] }]
    const first = await list({ roleId: firstRole })
    expect(first.entries).toEqual([expect.objectContaining({
      bookerId: userId, projectId: firstProject, roleName: "Lead", source: "search.query",
      attributes: preference.attributes, repeatedPreferences: flagged,
    })])
    const deletedRole = await list({ bookerId: userId, roleId: thirdRole })
    expect(deletedRole.entries).toContainEqual(expect.objectContaining({
      projectId: secondProject, projectName: null, roleName: null, source: "search.query", repeatedPreferences: flagged,
    }))
    expect(deletedRole.entries).toContainEqual(expect.objectContaining({ source: "search.count", repeatedPreferences: [] }))
    expect(deletedRole.entries).toContainEqual(expect.objectContaining({ source: "admin.deck.run", repeatedPreferences: [] }))
    expect((await list({ bookerId: other.userId })).entries[0]?.repeatedPreferences).toEqual([])

    // A stored value that no longer fits today's schema is shown raw instead of failing the page.
    await db.insert(audit).values({
      bookerId: userId, roleId: firstRole, projectId: firstProject, source: "deck.refill",
      attributes: { complexion: { anyOf: [] } }, resultCount: 0,
    })
    expect((await list({ bookerId: userId, limit: 1 })).entries[0]?.attributes)
      .toEqual({ complexion: { unrecognised: '{"anyOf":[]}' } })
    // A page link to an entry that doesn't exist is an error, not an empty history.
    await expect(list({ bookerId: userId, cursor: crypto.randomUUID() })).rejects.toMatchObject({ code: "BAD_REQUEST" })

    // A timestamp tie must still page each event once.
    await db.update(audit).set({ createdAt: new Date("2026-11-01T12:00:00.000Z") }).where(eq(audit.bookerId, userId))
    const page = await list({ bookerId: userId, limit: 4 })
    expect(page.nextCursor).toBe(page.entries.at(-1)?.id)
    const rest = await list({ bookerId: userId, limit: 4, cursor: page.nextCursor! })
    expect(rest.entries).toHaveLength(3)
    expect(rest.nextCursor).toBeNull()
    expect(new Set([...page.entries, ...rest.entries].map(({ id }) => id)).size).toBe(7)
  })
})
