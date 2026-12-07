import { schema, type Db } from "@workspace/db"
import {
  SENSITIVE_AUDIT_REPEAT_WINDOW_DAYS,
  roleRequirementSchema,
  type AdminSensitiveAuditEntry,
  type AdminSensitiveAuditInput,
} from "@workspace/schema"
import { and, desc, eq, gte, inArray, isNotNull, lte, sql } from "drizzle-orm"

import { AdminError } from "./errors.js"

const { sensitiveFilterAudit: audit, bookerProfiles, users, roles, projects } = schema

type Repeat = AdminSensitiveAuditEntry["repeatedPreferences"][number]
type Source = AdminSensitiveAuditEntry["source"]

/**
 * Sources where the booker applied the preference. Live counts (`search.count`) are left out:
 * the filter panel recounts every draft, so a choice ticked and unticked again would count. Ops
 * replays are someone else's use.
 */
const APPLIED_SOURCES = ["search.query", "deck.start", "deck.refill"] as const satisfies readonly Source[]
const isApplied = (source: Source) => (APPLIED_SOURCES as readonly Source[]).includes(source)

const DAY_MS = 86_400_000

async function repeatedPreferences(
  db: Db,
  entries: { id: string; bookerId: string; projectId: string | null; source: Source; createdAt: Date }[],
) {
  const attributable = entries.filter((entry) => entry.projectId && isApplied(entry.source))
  const byEntry = new Map<string, Repeat[]>()
  if (attributable.length === 0) return byEntry
  const bookerIds = [...new Set(attributable.map((entry) => entry.bookerId))]
  const times = attributable.map((entry) => entry.createdAt.getTime())
  const from = new Date(Math.min(...times) - SENSITIVE_AUDIT_REPEAT_WINDOW_DAYS * DAY_MS)
  const to = new Date(Math.max(...times) + SENSITIVE_AUDIT_REPEAT_WINDOW_DAYS * DAY_MS)

  // One row per attribute and choice; a range or yes/no gives one row with no choice. A choice
  // recurs when the same booker applied it in two or more projects, so overlapping lists match
  // ("deep" and "deep, medium" share "deep"). Several roles on one project count once.
  const matches = await db.execute<{ entryId: string; key: string; projectCount: number; choices: string[] }>(sql`
    with preferences as (
      select ${audit.id} as entry_id, ${audit.bookerId} as booker_id, ${audit.projectId} as project_id,
             attribute.key, choice.value as choice
      from ${audit}
      cross join lateral jsonb_each(${audit.attributes}) as attribute(key, value)
      cross join lateral (
        select distinct element #>> '{}' as value
        from jsonb_array_elements(
          case when jsonb_typeof(attribute.value->'anyOf') = 'array' then attribute.value->'anyOf' else '[null]'::jsonb end
        ) as elements(element)
      ) as choice
      where ${and(
        inArray(audit.bookerId, bookerIds),
        isNotNull(audit.projectId),
        inArray(audit.source, [...APPLIED_SOURCES]),
        gte(audit.createdAt, from),
        lte(audit.createdAt, to),
        sql`jsonb_typeof(${audit.attributes}) = 'object'`,
      )}
    ), repeats as (
      select booker_id, key, choice, count(distinct project_id)::int as project_count
      from preferences
      group by booker_id, key, choice
      having count(distinct project_id) >= 2
    )
    select p.entry_id as "entryId", p.key, max(r.project_count)::int as "projectCount",
           coalesce(array_agg(distinct p.choice order by p.choice) filter (where p.choice is not null), '{}') as choices
    from preferences p
    join repeats r on r.booker_id = p.booker_id and r.key = p.key and r.choice is not distinct from p.choice
    where ${inArray(sql`p.entry_id`, attributable.map((entry) => entry.id))}
    group by p.entry_id, p.key
    order by p.key
  `)
  for (const { entryId, ...repeat } of matches) {
    const flags = byEntry.get(entryId) ?? []
    flags.push(repeat)
    byEntry.set(entryId, flags)
  }
  return byEntry
}

/** Stored preferences, each checked on its own so one outdated value can't fail the page. */
function storedPreferences(stored: unknown): AdminSensitiveAuditEntry["attributes"] {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {}
  return Object.fromEntries(Object.entries(stored).map(([key, value]) => {
    const parsed = roleRequirementSchema.safeParse(value)
    return [key, parsed.success ? parsed.data : { unrecognised: JSON.stringify(value) }]
  }))
}

export async function listSensitiveAudit(db: Db, input: AdminSensitiveAuditInput) {
  if (input.cursor) {
    const [known] = await db.select({ id: audit.id }).from(audit).where(eq(audit.id, input.cursor))
    if (!known) throw new AdminError("That page of the audit is no longer available. Start from the newest entries.", "audit_cursor_not_found")
  }
  // Resolve a cursor by ID in SQL to keep the full timestamp precision and handle timestamp ties.
  const cursor = input.cursor
    ? db.select({ createdAt: audit.createdAt, id: audit.id }).from(audit).where(eq(audit.id, input.cursor))
    : undefined
  const rows = await db.select({
    id: audit.id,
    bookerId: audit.bookerId,
    bookerEmail: users.email,
    companyName: bookerProfiles.companyName,
    roleId: audit.roleId,
    roleName: roles.name,
    projectId: audit.projectId,
    projectName: projects.name,
    attributes: audit.attributes,
    resultCount: audit.resultCount,
    resultCountIsLowerBound: audit.resultCountIsLowerBound,
    source: audit.source,
    actorId: audit.actorId,
    createdAt: audit.createdAt,
  }).from(audit)
    .leftJoin(users, eq(users.id, audit.bookerId))
    .leftJoin(bookerProfiles, eq(bookerProfiles.userId, audit.bookerId))
    .leftJoin(roles, eq(roles.id, audit.roleId))
    .leftJoin(projects, eq(projects.id, audit.projectId))
    .where(and(
      input.bookerId ? eq(audit.bookerId, input.bookerId) : undefined,
      input.roleId ? eq(audit.roleId, input.roleId) : undefined,
      cursor ? sql`(${audit.createdAt}, ${audit.id}) < (${cursor})` : undefined,
    ))
    .orderBy(desc(audit.createdAt), desc(audit.id))
    .limit(input.limit + 1)

  const page = rows.slice(0, input.limit)
  const repeats = await repeatedPreferences(db, page)
  return {
    entries: page.map((entry) => ({
      ...entry,
      attributes: storedPreferences(entry.attributes),
      createdAt: entry.createdAt.toISOString(),
      repeatedPreferences: repeats.get(entry.id) ?? [],
    })),
    nextCursor: rows.length > input.limit ? page.at(-1)!.id : null,
  }
}
