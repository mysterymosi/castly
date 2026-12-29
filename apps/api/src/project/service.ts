import { allowsSensitiveFilters } from "@workspace/core"
import type { Db } from "@workspace/db"
import { schema } from "@workspace/db"
import {
  isTaxonomyAttributeKey,
  type TaxonomyAttributeKey,
} from "@workspace/schema"
import type {
  createProjectInput,
  createRoleInput,
  ProjectDetail,
  ProjectSummary,
  Role,
  RoleFormOptions,
  RoleRequirements,
  updateProjectInput,
  updateRoleInput,
} from "@workspace/schema"
import { and, asc, count, desc, eq, inArray, min, sql } from "drizzle-orm"
import type { z } from "zod"

import { activeCities } from "../booker/service.js"
import { assertApprovedForUpdate, hasProfessionalApproval } from "../booker/verification.js"
import { announceOpenRole, shootOver } from "../open-role/service.js"
import { requirementShapeError } from "../taxonomy/requirement-shape.js"
import { ProjectError } from "./errors.js"

type ProjectRow = typeof schema.projects.$inferSelect
type RoleRow = typeof schema.roles.$inferSelect
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]
type RoleFields = Omit<z.output<typeof createRoleInput>, "projectId">

type ProjectStats = {
  roleCount: number
  shortlistedCount: number
  matchCount: number
  shootStartsOn: string | null
}

type RoleStats = { shortlistId: string | null; shortlistedCount: number; matchCount: number }

const NO_ROLE_STATS: RoleStats = { shortlistId: null, shortlistedCount: 0, matchCount: 0 }

function toSummary(row: ProjectRow, stats: ProjectStats): ProjectSummary {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    status: row.status,
    ...stats,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** The booker's own project. Someone else's project is indistinguishable from a missing one. */
async function ownedProject(db: Db, bookerId: string, projectId: string) {
  const [row] = await db
    .select()
    .from(schema.projects)
    .where(and(eq(schema.projects.id, projectId), eq(schema.projects.bookerId, bookerId)))
    .limit(1)
  if (!row) throw new ProjectError("Project not found", "project_not_found")
  return row
}

function assertEditable(project: ProjectRow) {
  if (project.status === "archived") {
    throw new ProjectError("Archived projects are read-only", "project_archived")
  }
}

/**
 * Per role: the booker's shortlist for it, how many talents are on it, and how many mutual
 * interests it has. Three grouped queries, whatever the number of roles.
 */
async function roleStats(db: Db, bookerId: string, roleIds: string[]): Promise<Map<string, RoleStats>> {
  const stats = new Map<string, RoleStats>(roleIds.map((id) => [id, { ...NO_ROLE_STATS }]))
  if (roleIds.length === 0) return stats
  const [lists, matches] = await Promise.all([
    db
      .select({
        roleId: schema.shortlists.roleId,
        shortlistId: schema.shortlists.id,
        entries: sql<number>`(select count(*)::int from ${schema.shortlistEntries} e where e.shortlist_id = ${schema.shortlists.id})`,
      })
      .from(schema.shortlists)
      .where(and(eq(schema.shortlists.bookerId, bookerId), inArray(schema.shortlists.roleId, roleIds))),
    db
      .select({ roleId: schema.matches.roleId, matches: count() })
      .from(schema.matches)
      .where(and(eq(schema.matches.bookerId, bookerId), inArray(schema.matches.roleId, roleIds)))
      .groupBy(schema.matches.roleId),
  ])
  for (const list of lists) {
    const role = stats.get(list.roleId!)
    if (role) Object.assign(role, { shortlistId: list.shortlistId, shortlistedCount: list.entries })
  }
  for (const row of matches) {
    const role = stats.get(row.roleId!)
    if (role) role.matchCount = row.matches
  }
  return stats
}

/**
 * Per project: distinct talents shortlisted across its roles, and its mutual interests.
 */
async function projectStats(db: Db, bookerId: string, projectIds: string[]) {
  const stats = new Map<string, { shortlistedCount: number; matchCount: number }>(
    projectIds.map((id) => [id, { shortlistedCount: 0, matchCount: 0 }]),
  )
  if (projectIds.length === 0) return stats
  const [shortlisted, matches] = await Promise.all([
    db
      .select({
        projectId: schema.roles.projectId,
        talents: sql<number>`count(distinct ${schema.shortlistEntries.talentId})::int`,
      })
      .from(schema.roles)
      .innerJoin(
        schema.shortlists,
        and(eq(schema.shortlists.roleId, schema.roles.id), eq(schema.shortlists.bookerId, bookerId)),
      )
      .innerJoin(schema.shortlistEntries, eq(schema.shortlistEntries.shortlistId, schema.shortlists.id))
      .where(inArray(schema.roles.projectId, projectIds))
      .groupBy(schema.roles.projectId),
    db
      .select({ projectId: schema.roles.projectId, matches: count() })
      .from(schema.matches)
      .innerJoin(schema.roles, eq(schema.matches.roleId, schema.roles.id))
      .where(and(eq(schema.matches.bookerId, bookerId), inArray(schema.roles.projectId, projectIds)))
      .groupBy(schema.roles.projectId),
  ])
  for (const row of shortlisted) stats.get(row.projectId)!.shortlistedCount = row.talents
  for (const row of matches) stats.get(row.projectId)!.matchCount = row.matches
  return stats
}

async function loadRoles(db: Db, bookerId: string, projectId: string): Promise<Role[]> {
  const rows = await db
    .select({
      role: schema.roles,
      categoryName: schema.categories.name,
      cityName: schema.cities.name,
      shootOver: shootOver(),
    })
    .from(schema.roles)
    .leftJoin(schema.categories, eq(schema.roles.categoryId, schema.categories.id))
    .leftJoin(schema.cities, eq(schema.roles.cityId, schema.cities.id))
    .where(eq(schema.roles.projectId, projectId))
    .orderBy(asc(schema.roles.createdAt))
  const stats = await roleStats(db, bookerId, rows.map((r) => r.role.id))
  return rows.map(({ role, categoryName, cityName, shootOver }) => ({
    id: role.id,
    projectId: role.projectId,
    name: role.name,
    brief: role.brief,
    categoryId: role.categoryId,
    categoryName,
    cityId: role.cityId,
    cityName,
    shootStartsOn: role.shootStartsOn,
    shootEndsOn: role.shootEndsOn,
    rateMin: role.rateMin === null ? null : Number(role.rateMin),
    rateMax: role.rateMax === null ? null : Number(role.rateMax),
    rateCurrency: role.rateCurrency,
    requirements: role.requirements as RoleRequirements,
    isPublished: role.isPublished,
    shootOver,
    boardRemoval: role.boardRemovalReason,
    ...(stats.get(role.id) ?? NO_ROLE_STATS),
    createdAt: role.createdAt.toISOString(),
    updatedAt: role.updatedAt.toISOString(),
  }))
}

async function detail(db: Db, project: ProjectRow): Promise<ProjectDetail> {
  const [roles, stats] = await Promise.all([
    loadRoles(db, project.bookerId, project.id),
    projectStats(db, project.bookerId, [project.id]),
  ])
  const starts = roles.map((r) => r.shootStartsOn).filter((d): d is string => d !== null).sort()
  return {
    ...toSummary(project, { roleCount: roles.length, shootStartsOn: starts[0] ?? null, ...stats.get(project.id)! }),
    roles,
  }
}

/**
 * Active projects by default, newest first, with how many roles each has, the earliest shoot,
 * and the shortlist and match counts across its roles.
 */
export async function listProjects(
  db: Db,
  bookerId: string,
  includeArchived: boolean,
): Promise<ProjectSummary[]> {
  const rows = await db
    .select({
      project: schema.projects,
      roleCount: count(schema.roles.id),
      shootStartsOn: min(schema.roles.shootStartsOn),
    })
    .from(schema.projects)
    .leftJoin(schema.roles, eq(schema.roles.projectId, schema.projects.id))
    .where(
      and(
        eq(schema.projects.bookerId, bookerId),
        includeArchived ? undefined : eq(schema.projects.status, "active"),
      ),
    )
    .groupBy(schema.projects.id)
    .orderBy(desc(schema.projects.createdAt))
  const stats = await projectStats(db, bookerId, rows.map((r) => r.project.id))
  return rows.map((row) =>
    toSummary(row.project, { roleCount: row.roleCount, shootStartsOn: row.shootStartsOn, ...stats.get(row.project.id)! }),
  )
}

export async function getProject(db: Db, bookerId: string, projectId: string) {
  return detail(db, await ownedProject(db, bookerId, projectId))
}

export async function createProject(
  db: Db,
  bookerId: string,
  input: z.output<typeof createProjectInput>,
): Promise<ProjectDetail> {
  const [profile] = await db
    .select({ userId: schema.bookerProfiles.userId })
    .from(schema.bookerProfiles)
    .where(eq(schema.bookerProfiles.userId, bookerId))
    .limit(1)
  if (!profile) {
    throw new ProjectError("Finish your booker profile first", "booker_profile_required")
  }
  const [row] = await db
    .insert(schema.projects)
    .values({ bookerId, name: input.name, type: input.type })
    .returning()
  return detail(db, row!)
}

export async function updateProject(
  db: Db,
  bookerId: string,
  input: z.output<typeof updateProjectInput>,
): Promise<ProjectDetail> {
  assertEditable(await ownedProject(db, bookerId, input.projectId))
  const [row] = await db
    .update(schema.projects)
    .set({ name: input.name, type: input.type, updatedAt: new Date() })
    .where(eq(schema.projects.id, input.projectId))
    .returning()
  return detail(db, row!)
}

/**
 * Idempotent. Archived projects drop out of the default list and become read-only, and their
 * roles come off the open-roles board.
 */
export async function archiveProject(
  db: Db,
  bookerId: string,
  projectId: string,
): Promise<ProjectDetail> {
  const project = await ownedProject(db, bookerId, projectId)
  if (project.status === "archived") return detail(db, project)
  const archived = await db.transaction(async (tx) => {
    // The project row is updated first: it is the lock `publishRole` waits on.
    const [row] = await tx
      .update(schema.projects)
      .set({ status: "archived", updatedAt: new Date() })
      .where(eq(schema.projects.id, projectId))
      .returning()
    await tx
      .update(schema.roles)
      .set({ isPublished: false, publishedAt: null, updatedAt: new Date() })
      .where(and(eq(schema.roles.projectId, projectId), eq(schema.roles.isPublished, true)))
    return row!
  })
  return detail(db, archived)
}

/** Active slugs for a taxonomy-backed attribute: the values a requirement may name. */
async function taxonomySlugs(db: Pick<Db, "select">, key: TaxonomyAttributeKey): Promise<string[]> {
  const table = key === "languages" ? schema.languages : schema.accents
  const rows = await db.select({ slug: table.slug }).from(table).where(eq(table.active, true))
  return rows.map((row) => row.slug)
}

/**
 * Requirements are keyed by active attribute definitions and shaped by their data type. A
 * sensitive-tier attribute is only accepted on a role with a written brief (PRD §7.3.1): the
 * brief is the declared purpose that makes the sensitive requirement legitimate.
 */
async function validateRequirements(db: Pick<Db, "select">, requirements: RoleRequirements, brief: string | null) {
  const keys = Object.keys(requirements)
  if (keys.length === 0) return
  const definitions = await db
    .select({
      key: schema.attributeDefinitions.key,
      dataType: schema.attributeDefinitions.dataType,
      tier: schema.attributeDefinitions.tier,
      options: schema.attributeDefinitions.options,
    })
    .from(schema.attributeDefinitions)
    .where(
      and(
        inArray(schema.attributeDefinitions.key, keys),
        eq(schema.attributeDefinitions.active, true),
      ),
    )
  const byKey = new Map(definitions.map((d) => [d.key, d]))
  for (const key of keys) {
    const definition = byKey.get(key)
    if (!definition) throw new ProjectError(`Unknown attribute "${key}"`, "invalid_requirement")
    const options = isTaxonomyAttributeKey(key)
      ? await taxonomySlugs(db, key)
      : definition.options
    const problem = requirementShapeError(key, definition.dataType, requirements[key]!, options)
    if (problem) throw new ProjectError(problem, "invalid_requirement")
    if (definition.tier !== "standard" && !allowsSensitiveFilters({ brief, projectStatus: "active" })) {
      throw new ProjectError(
        `"${key}" is a sensitive attribute: write a brief for this role before requiring it`,
        "sensitive_requires_brief",
      )
    }
  }
}

async function assertCategory(db: Pick<Db, "select">, categoryId: string | null) {
  if (categoryId === null) return
  const [category] = await db
    .select({ id: schema.categories.id })
    .from(schema.categories)
    .where(and(eq(schema.categories.id, categoryId), eq(schema.categories.active, true)))
    .limit(1)
  if (!category) throw new ProjectError("Choose a category from the list", "unknown_category")
}

async function assertCity(db: Pick<Db, "select">, cityId: string | null | undefined) {
  if (!cityId) return
  const [city] = await db
    .select({ id: schema.cities.id })
    .from(schema.cities)
    .where(and(eq(schema.cities.id, cityId), eq(schema.cities.active, true)))
    .limit(1)
  if (!city) throw new ProjectError("Choose a city from the list", "unknown_city")
}

function roleValues(fields: RoleFields) {
  return {
    name: fields.name,
    brief: fields.brief,
    categoryId: fields.categoryId,
    // Drizzle skips an undefined value, so an update without a city keeps the saved one.
    cityId: fields.cityId,
    shootStartsOn: fields.shootStartsOn,
    shootEndsOn: fields.shootEndsOn,
    rateMin: fields.rateMin === null ? null : String(fields.rateMin),
    rateMax: fields.rateMax === null ? null : String(fields.rateMax),
    requirements: fields.requirements,
  }
}

export async function createRole(
  db: Db,
  bookerId: string,
  input: z.output<typeof createRoleInput>,
): Promise<ProjectDetail> {
  const project = await db.transaction(async (tx) => {
    // The lock archiving takes, so no role lands in a project that is being archived.
    const [owned] = await tx
      .select()
      .from(schema.projects)
      .where(and(eq(schema.projects.id, input.projectId), eq(schema.projects.bookerId, bookerId)))
      .for("update")
    if (!owned) throw new ProjectError("Project not found", "project_not_found")
    assertEditable(owned)
    await assertCategory(tx, input.categoryId)
    await assertCity(tx, input.cityId)
    await validateRequirements(tx, input.requirements, input.brief)
    await tx.insert(schema.roles).values({ projectId: owned.id, ...roleValues(input) })
    return owned
  })
  return detail(db, project)
}

/**
 * The booker's own role and its project, with the project locked. Edits, publishing and archiving
 * all take that lock, so none of them can act on a state another is changing. The role is read
 * after the lock is held: read together, it could predate a change this waited for.
 */
async function lockOwnedRole(tx: Tx, bookerId: string, roleId: string) {
  const [project] = await tx
    .select()
    .from(schema.projects)
    .where(
      and(
        eq(schema.projects.bookerId, bookerId),
        inArray(
          schema.projects.id,
          tx.select({ id: schema.roles.projectId }).from(schema.roles).where(eq(schema.roles.id, roleId)),
        ),
      ),
    )
    .for("update")
  if (!project) throw new ProjectError("Role not found", "role_not_found")
  const [role] = await tx.select().from(schema.roles).where(eq(schema.roles.id, roleId))
  if (!role) throw new ProjectError("Role not found", "role_not_found")
  return { project, role }
}

/** A role on the board always shows these three; dates and rate are optional (PRD §7.4). */
function assertBoardReady(role: Pick<RoleRow, "brief" | "categoryId" | "cityId">) {
  const missing = [
    role.brief ? null : "a brief",
    role.categoryId ? null : "a category",
    role.cityId ? null : "a location",
  ].filter((field) => field !== null)
  if (missing.length === 0) return
  throw new ProjectError(
    `A role on the open-roles board needs ${new Intl.ListFormat("en").format(missing)}`,
    "board_incomplete",
  )
}

export async function updateRole(
  db: Db,
  bookerId: string,
  input: z.output<typeof updateRoleInput>,
): Promise<ProjectDetail> {
  const project = await db.transaction(async (tx) => {
    const owned = await lockOwnedRole(tx, bookerId, input.roleId)
    assertEditable(owned.project)
    await assertCategory(tx, input.categoryId)
    await assertCity(tx, input.cityId)
    await validateRequirements(tx, input.requirements, input.brief)
    if (owned.role.isPublished) {
      // Editing a role on the board publishes the new text, so it needs what publishing needs.
      if (!(await hasProfessionalApproval(tx, bookerId))) {
        throw new ProjectError(
          "Your professional verification is no longer active. Take this role off the open-roles board to edit it.",
          "approval_lapsed",
        )
      }
      assertBoardReady({ ...input, cityId: input.cityId === undefined ? owned.role.cityId : input.cityId })
    }
    await tx
      .update(schema.roles)
      .set({ ...roleValues(input), updatedAt: new Date() })
      .where(eq(schema.roles.id, input.roleId))
    return owned.project
  })
  return detail(db, project)
}

/** Idempotent: a role already on the board keeps its first publish time. */
export async function publishRole(db: Db, bookerId: string, roleId: string): Promise<ProjectDetail> {
  const project = await db.transaction(async (tx) => {
    await assertApprovedForUpdate(tx, bookerId)
    const owned = await lockOwnedRole(tx, bookerId, roleId)
    assertEditable(owned.project)
    if (owned.role.boardRemovedAt) {
      throw new ProjectError("Castly removed this role from the open-roles board", "removed_from_board")
    }
    assertBoardReady(owned.role)
    if (!owned.role.isPublished) {
      const [shoot] = await tx.select({ over: shootOver() }).from(schema.roles).where(eq(schema.roles.id, roleId))
      if (shoot?.over) {
        throw new ProjectError("This role's shoot dates have passed. Change them to publish it.", "shoot_over")
      }
      await tx
        .update(schema.roles)
        .set({ isPublished: true, publishedAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.roles.id, roleId))
      await announceOpenRole(tx, roleId)
    }
    return owned.project
  })
  return detail(db, project)
}

/** Idempotent. */
export async function unpublishRole(db: Db, bookerId: string, roleId: string): Promise<ProjectDetail> {
  const project = await db.transaction(async (tx) => {
    const owned = await lockOwnedRole(tx, bookerId, roleId)
    if (owned.role.isPublished) {
      await tx
        .update(schema.roles)
        .set({ isPublished: false, publishedAt: null, updatedAt: new Date() })
        .where(eq(schema.roles.id, roleId))
    }
    return owned.project
  })
  return detail(db, project)
}

/** Choices for the role form: active categories and active attributes requirements may use. */
export async function roleFormOptions(db: Db): Promise<RoleFormOptions> {
  const categories = await db
    .select({ id: schema.categories.id, slug: schema.categories.slug, name: schema.categories.name })
    .from(schema.categories)
    .where(eq(schema.categories.active, true))
    .orderBy(asc(schema.categories.sort), asc(schema.categories.name))
  const attributes = await db
    .select({
      key: schema.attributeDefinitions.key,
      label: schema.attributeDefinitions.label,
      dataType: schema.attributeDefinitions.dataType,
      tier: schema.attributeDefinitions.tier,
      options: schema.attributeDefinitions.options,
    })
    .from(schema.attributeDefinitions)
    .where(eq(schema.attributeDefinitions.active, true))
    .orderBy(asc(schema.attributeDefinitions.label))
  const resolved = await Promise.all(
    attributes.map(async (a) => {
      if (a.tier === "prohibited") return []
      // Taxonomy-backed keys take their options from the live table, not the definition.
      const options = isTaxonomyAttributeKey(a.key) ? await taxonomySlugs(db, a.key) : a.options
      return [{ ...a, tier: a.tier, options: options ?? null }]
    }),
  )
  return { categories, cities: await activeCities(db), attributes: resolved.flat() }
}
