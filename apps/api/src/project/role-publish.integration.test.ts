import { setTimeout as sleep } from "node:timers/promises"

import { schema, type Db } from "@workspace/db"
import { eq, sql, type SQL } from "drizzle-orm"
import { afterEach, describe, expect, it } from "vitest"

import { db } from "../db.js"
import { booker, caller, cleanupDeckFixtures, newUser, world, type World } from "../test/deck-fixtures.js"
import { archiveProject } from "./service.js"

const brief = "Warm, confident lead for a bank's TV spot. Two shoot days."

async function talentApi() {
  const api = caller(await newUser("board-talent"))
  await api.auth.enableMode({ mode: "talent" })
  return api
}

async function adminApi() {
  const userId = await newUser("board-admin")
  await db.insert(schema.userModes).values({ userId, mode: "admin" })
  return { userId, api: caller(userId) }
}

function roleFields(w: World) {
  return {
    name: "Lead actress",
    brief: brief as string | null,
    categoryId: w.categoryId as string | null,
    cityId: w.cityId as string | null,
    shootStartsOn: "2090-03-08",
    shootEndsOn: "2090-03-09",
    rateMin: 150_000,
    rateMax: 300_000,
  }
}

/** A verified booker with a role that is ready to publish. */
async function readyRole(w: World, overrides: Partial<ReturnType<typeof roleFields>> = {}) {
  const b = await booker(w, "board-booker")
  const project = await b.api.project.create({ name: "Secret bank campaign" })
  const fields = { ...roleFields(w), ...overrides }
  const { roles } = await b.api.role.create({ projectId: project.id, ...fields })
  return { ...b, projectId: project.id, roleId: roles[0]!.id, fields }
}

async function onBoard(api: Awaited<ReturnType<typeof talentApi>>, roleId: string) {
  return (await api.openRole.browse()).roles.find((r) => r.id === roleId)
}

describe("publishing a role to the open-roles board", () => {
  afterEach(cleanupDeckFixtures)

  it("keeps a new role off the board until it is published, and removes it on unpublish", async () => {
    const w = await world()
    const r = await readyRole(w)
    const talent = await talentApi()
    expect(await onBoard(talent, r.roleId)).toBeUndefined()

    const published = await r.api.role.publish({ roleId: r.roleId })
    expect(published.roles[0]).toMatchObject({ isPublished: true, cityId: w.cityId, cityName: "Lagos" })
    expect(await onBoard(talent, r.roleId)).toBeDefined()

    const unpublished = await r.api.role.unpublish({ roleId: r.roleId })
    expect(unpublished.roles[0]).toMatchObject({ isPublished: false, boardRemoval: null })
    expect(await onBoard(talent, r.roleId)).toBeUndefined()
  })

  it("shows talent only the public fields", async () => {
    const w = await world()
    const r = await readyRole(w)
    await r.api.role.publish({ roleId: r.roleId })
    // Exact: the booker, project name and requirements must never reach talent.
    expect(await onBoard(await talentApi(), r.roleId)).toEqual({
      id: r.roleId,
      name: "Lead actress",
      brief,
      categoryId: w.categoryId,
      categoryName: "Actors",
      cityId: w.cityId,
      cityName: "Lagos",
      shootStartsOn: "2090-03-08",
      shootEndsOn: "2090-03-09",
      rateMin: 150_000,
      rateMax: 300_000,
      rateCurrency: "NGN",
      bookerVerified: true,
      publishedAt: expect.any(String),
      hand: "other_category",
    })
  })

  it("lets a booker whose approval lapsed withdraw a role but not publish one", async () => {
    const r = await readyRole(await world())
    await r.api.role.publish({ roleId: r.roleId })
    await db.delete(schema.verifications).where(eq(schema.verifications.userId, r.userId))

    expect(await onBoard(await talentApi(), r.roleId)).toMatchObject({ bookerVerified: false })
    await r.api.role.unpublish({ roleId: r.roleId })
    await expect(r.api.role.publish({ roleId: r.roleId })).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Professional verification is required",
    })
  })

  it.each([
    ["brief", { brief: null }],
    ["category", { categoryId: null }],
    ["location", { cityId: null }],
  ])("refuses to publish without a %s", async (missing, overrides) => {
    const r = await readyRole(await world(), overrides)
    await expect(r.api.role.publish({ roleId: r.roleId })).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: expect.stringContaining(missing),
    })
  })

  it("refuses an edit that would strip a published role of what the board shows", async () => {
    const r = await readyRole(await world())
    await r.api.role.publish({ roleId: r.roleId })
    await expect(
      r.api.role.update({ roleId: r.roleId, ...r.fields, brief: null }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" })
    // Leaving the city out keeps it; other edits go straight to the board.
    const { cityId: _cityId, ...rest } = r.fields
    const updated = await r.api.role.update({ roleId: r.roleId, ...rest, name: "Lead, renamed" })
    expect(updated.roles[0]).toMatchObject({ name: "Lead, renamed", cityId: r.fields.cityId, isPublished: true })
  })

  it("refuses to publish a role whose shoot is over, until its dates are fixed", async () => {
    const past = { shootStartsOn: "2020-01-01", shootEndsOn: "2020-01-02" }
    const r = await readyRole(await world(), past)
    await expect(r.api.role.publish({ roleId: r.roleId })).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: expect.stringContaining("dates have passed"),
    })
    await r.api.role.update({ roleId: r.roleId, ...r.fields, shootStartsOn: "2090-03-08", shootEndsOn: "2090-03-09" })
    const published = await r.api.role.publish({ roleId: r.roleId })
    expect(published.roles[0]).toMatchObject({ isPublished: true, shootOver: false })
  })

  it("tells the booker when a published role's shoot has ended, since talent no longer see it", async () => {
    const r = await readyRole(await world())
    await r.api.role.publish({ roleId: r.roleId })
    const talent = await talentApi()
    const today = sql`(now() at time zone 'Africa/Lagos')::date`
    const setLastDay = (day: SQL) =>
      db.update(schema.roles).set({ shootStartsOn: day, shootEndsOn: null }).where(eq(schema.roles.id, r.roleId))
    const role = async () => (await r.api.project.get({ projectId: r.projectId })).roles[0]

    await setLastDay(today)
    expect(await role()).toMatchObject({ isPublished: true, shootOver: false })
    expect(await onBoard(talent, r.roleId)).toBeDefined()

    await setLastDay(sql`${today} - 1`)
    expect(await role()).toMatchObject({ isPublished: true, shootOver: true })
    expect(await onBoard(talent, r.roleId)).toBeUndefined()
  })

  it("stops a booker whose approval lapsed from changing what's on the board", async () => {
    const r = await readyRole(await world())
    await r.api.role.publish({ roleId: r.roleId })
    await db.delete(schema.verifications).where(eq(schema.verifications.userId, r.userId))
    const edit = { roleId: r.roleId, ...r.fields, brief: "A different job entirely." }

    await expect(r.api.role.update(edit)).rejects.toMatchObject({ code: "FORBIDDEN" })
    expect(await onBoard(await talentApi(), r.roleId)).toMatchObject({ brief })

    // Off the board, the role is private again and theirs to edit.
    await r.api.role.unpublish({ roleId: r.roleId })
    expect((await r.api.role.update(edit)).roles[0]).toMatchObject({ brief: edit.brief })
  })

  it("keeps the first publish time when published twice", async () => {
    const r = await readyRole(await world())
    await r.api.role.publish({ roleId: r.roleId })
    const talent = await talentApi()
    const first = await onBoard(talent, r.roleId)
    await r.api.role.publish({ roleId: r.roleId })
    expect((await onBoard(talent, r.roleId))?.publishedAt).toBe(first!.publishedAt)
  })

  it("does not let another booker publish or unpublish the role", async () => {
    const w = await world()
    const r = await readyRole(w)
    const other = await booker(w, "board-other")
    await expect(other.api.role.publish({ roleId: r.roleId })).rejects.toMatchObject({ code: "NOT_FOUND" })
    await expect(other.api.role.unpublish({ roleId: r.roleId })).rejects.toMatchObject({ code: "NOT_FOUND" })
  })

  it("takes a project's roles off the board when it is archived", async () => {
    const r = await readyRole(await world())
    await r.api.role.publish({ roleId: r.roleId })
    const archived = await r.api.project.archive({ projectId: r.projectId })
    expect(archived.roles[0]).toMatchObject({ isPublished: false })
    expect(await onBoard(await talentApi(), r.roleId)).toBeUndefined()
    await expect(r.api.role.publish({ roleId: r.roleId })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" })
  })

  it("adds no role to a project that is being archived", async () => {
    const r = await readyRole(await world())
    let adding: Promise<unknown> | undefined
    await db.transaction(async (tx) => {
      await archiveProject(tx as unknown as Db, r.userId, r.projectId)
      // Archived but not yet committed, so an unlocked read still sees an active project.
      adding = r.api.role.create({ projectId: r.projectId, ...r.fields })
        .then(() => "succeeded", (error: { code?: string }) => error.code)
      await sleep(400)
    })
    expect(await adding).toBe("PRECONDITION_FAILED")
    expect((await r.api.project.get({ projectId: r.projectId })).roles).toHaveLength(1)
  })

  it("hides a suspended booker's roles", async () => {
    const r = await readyRole(await world())
    await r.api.role.publish({ roleId: r.roleId })
    await db.update(schema.users).set({ status: "suspended" }).where(eq(schema.users.id, r.userId))
    expect(await onBoard(await talentApi(), r.roleId)).toBeUndefined()
  })

  it("lets an admin take down a role that solicits fees, and keeps it down", async () => {
    const r = await readyRole(await world())
    const admin = await adminApi()
    const takedown = { roleId: r.roleId, reason: "fee_solicitation" } as const
    await expect(admin.api.admin.openRoles.unpublish(takedown)).rejects.toMatchObject({ code: "CONFLICT" })
    await r.api.role.publish({ roleId: r.roleId })

    await expect(r.api.admin.openRoles.unpublish(takedown)).rejects.toMatchObject({ code: "FORBIDDEN" })
    await expect(admin.api.admin.openRoles.unpublish(takedown)).resolves.toEqual({ ok: true })

    expect(await onBoard(await talentApi(), r.roleId)).toBeUndefined()
    await expect(r.api.role.publish({ roleId: r.roleId })).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: expect.stringContaining("removed"),
    })
    // The project and role survive, and the booker can see why.
    const project = await r.api.project.get({ projectId: r.projectId })
    expect(project.roles[0]).toMatchObject({ isPublished: false, boardRemoval: "fee_solicitation" })
    const [stored] = await db.select().from(schema.roles).where(eq(schema.roles.id, r.roleId))
    expect(stored).toMatchObject({ boardRemovedBy: admin.userId, boardRemovedAt: expect.any(Date) })
  })

  it("rejects an unknown city and offers the active ones", async () => {
    const w = await world()
    const r = await readyRole(w)
    await expect(
      r.api.role.update({ roleId: r.roleId, ...r.fields, cityId: w.categoryId }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" })
    expect((await r.api.role.formOptions()).cities.map((c) => c.id)).toContain(w.cityId)
  })

  it("is for talent only", async () => {
    const b = await booker(await world(), "board-reader")
    await expect(b.api.openRole.browse()).rejects.toMatchObject({ code: "FORBIDDEN" })
  })
})
