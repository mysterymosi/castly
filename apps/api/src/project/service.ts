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

import { requirementShapeError } from "../taxonomy/requirement-shape.js"
import { ProjectError } from "./errors.js"

type ProjectRow = typeof schema.projects.$inferSelect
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
    .select({ role: schema.roles, categoryName: schema.categories.name })
    .from(schema.roles)
    .leftJoin(schema.categories, eq(schema.roles.categoryId, schema.categories.id))
    .where(eq(schema.roles.projectId, projectId))
    .orderBy(asc(schema.roles.createdAt))
  const stats = await roleStats(db, bookerId, rows.map((r) => r.role.id))
  return rows.map(({ role, categoryName }) => ({
    id: role.id,
    projectId: role.projectId,
    name: role.name,
    brief: role.brief,
    categoryId: role.categoryId,
    categoryName,
    shootStartsOn: role.shootStartsOn,
    shootEndsOn: role.shootEndsOn,
    rateMin: role.rateMin === null ? null : Number(role.rateMin),
    rateMax: role.rateMax === null ? null : Number(role.rateMax),
    rateCurrency: role.rateCurrency,
    requirements: role.requirements as RoleRequirements,
    isPublished: role.isPublished,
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

/** Idempotent. Archived projects drop out of the default list and become read-only. */
export async function archiveProject(
  db: Db,
  bookerId: string,
  projectId: string,
): Promise<ProjectDetail> {
  const project = await ownedProject(db, bookerId, projectId)
  if (project.status === "archived") return detail(db, project)
  const [row] = await db
    .update(schema.projects)
    .set({ status: "archived", updatedAt: new Date() })
    .where(eq(schema.projects.id, projectId))
    .returning()
  return detail(db, row!)
}

/** Active slugs for a taxonomy-backed attribute: the values a requirement may name. */
async function taxonomySlugs(db: Db, key: TaxonomyAttributeKey): Promise<string[]> {
  const table = key === "languages" ? schema.languages : schema.accents
  const rows = await db.select({ slug: table.slug }).from(table).where(eq(table.active, true))
  return rows.map((row) => row.slug)
}

/**
 * Requirements are keyed by active attribute definitions and shaped by their data type. A
 * sensitive-tier attribute is only accepted on a role with a written brief (PRD §7.3.1): the
 * brief is the declared purpose that makes the sensitive requirement legitimate.
 */
async function validateRequirements(db: Db, requirements: RoleRequirements, brief: string | null) {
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

async function assertCategory(db: Db, categoryId: string | null) {
  if (categoryId === null) return
  const [category] = await db
    .select({ id: schema.categories.id })
    .from(schema.categories)
    .where(and(eq(schema.categories.id, categoryId), eq(schema.categories.active, true)))
    .limit(1)
  if (!category) throw new ProjectError("Choose a category from the list", "unknown_category")
}

function roleValues(fields: RoleFields) {
  return {
    name: fields.name,
    brief: fields.brief,
    categoryId: fields.categoryId,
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
  const project = await ownedProject(db, bookerId, input.projectId)
  assertEditable(project)
  await assertCategory(db, input.categoryId)
  await validateRequirements(db, input.requirements, input.brief)
  await db.insert(schema.roles).values({ projectId: project.id, ...roleValues(input) })
  return detail(db, project)
}

export async function updateRole(
  db: Db,
  bookerId: string,
  input: z.output<typeof updateRoleInput>,
): Promise<ProjectDetail> {
  const [owned] = await db
    .select({ project: schema.projects })
    .from(schema.roles)
    .innerJoin(schema.projects, eq(schema.roles.projectId, schema.projects.id))
    .where(and(eq(schema.roles.id, input.roleId), eq(schema.projects.bookerId, bookerId)))
    .limit(1)
  if (!owned) throw new ProjectError("Role not found", "role_not_found")
  assertEditable(owned.project)
  await assertCategory(db, input.categoryId)
  await validateRequirements(db, input.requirements, input.brief)
  await db
    .update(schema.roles)
    .set({ ...roleValues(input), updatedAt: new Date() })
    .where(eq(schema.roles.id, input.roleId))
  return detail(db, owned.project)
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
  return { categories, attributes: resolved.flat() }
}
