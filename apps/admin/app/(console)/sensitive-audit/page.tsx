import { TRPCClientError } from "@trpc/client"
import { SENSITIVE_AUDIT_REPEAT_WINDOW_DAYS, adminSensitiveAuditInput, type AdminSensitiveAuditEntry } from "@workspace/schema"
import { Button } from "@workspace/ui/components/button"
import type { Metadata } from "next"
import Link from "next/link"

import { TableFrame } from "@/components/deck-parts"
import { ErrorNote, Field } from "@/components/field"
import { adminCall } from "@/lib/api"
import { dateTime, param } from "@/lib/format"

export const metadata: Metadata = { title: "Sensitive-filter audit · Castly ops" }

const sourceNames: Record<AdminSensitiveAuditEntry["source"], string> = {
  "search.query": "Search",
  "search.count": "Live count",
  "deck.start": "Deck start",
  "deck.refill": "Deck refill",
  "admin.deck.run": "Ops replay",
}

function auditHref(filters: { bookerId?: string; roleId?: string; cursor?: string }) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value)
  }
  return params.size > 0 ? `/sensitive-audit?${params}` : "/sensitive-audit"
}

type Preference = AdminSensitiveAuditEntry["attributes"][string]
type Repeat = AdminSensitiveAuditEntry["repeatedPreferences"][number]

function preferenceText(requirement: Preference) {
  if ("unrecognised" in requirement) return `Stored as ${requirement.unrecognised}`
  if ("anyOf" in requirement) return requirement.anyOf.join(", ")
  if ("equals" in requirement) return requirement.equals ? "Yes" : "No"
  if (requirement.min !== undefined && requirement.max !== undefined) return `${requirement.min}–${requirement.max}`
  return requirement.min !== undefined ? `At least ${requirement.min}` : `At most ${requirement.max}`
}

function repeatText({ choices, projectCount }: Repeat) {
  return choices.length > 0
    ? `${choices.join(", ")} also applied in other projects (${projectCount} in all)`
    : `Applied in ${projectCount} projects`
}

function AuditRow({ entry }: { entry: AdminSensitiveAuditEntry }) {
  const flags = new Map(entry.repeatedPreferences.map((repeat) => [repeat.key, repeat]))
  return (
    <tr>
      <td className="whitespace-nowrap"><time dateTime={entry.createdAt}>{dateTime(entry.createdAt)}</time></td>
      <td className="min-w-40 break-all">
        <Link href={auditHref({ bookerId: entry.bookerId })} className="font-medium underline underline-offset-4">
          {entry.bookerEmail ?? entry.bookerId}
        </Link>
        {entry.companyName ? <div className="text-muted-foreground">{entry.companyName}</div> : null}
      </td>
      <td className="min-w-40 break-all">
        <Link href={auditHref({ bookerId: entry.bookerId, roleId: entry.roleId })} className="font-medium underline underline-offset-4">
          {entry.roleName ?? entry.roleId}
        </Link>
        <div className="text-muted-foreground">{entry.projectName ?? entry.projectId ?? "Project unavailable"}</div>
      </td>
      <td className="min-w-56">
        <dl className="grid gap-2">
          {Object.entries(entry.attributes).map(([key, requirement]) => (
            <div key={key}>
              <dt className="font-medium capitalize">{key.replaceAll("_", " ")}</dt>
              <dd className="break-words">{preferenceText(requirement)}</dd>
              {flags.has(key) ? <dd className="font-medium">{repeatText(flags.get(key)!)}</dd> : null}
            </div>
          ))}
        </dl>
      </td>
      <td className="whitespace-nowrap tabular-nums">
        {entry.resultCount.toLocaleString("en-GB")}{entry.resultCountIsLowerBound ? "+" : ""}
      </td>
      <td className="min-w-28">
        {sourceNames[entry.source]}
        {entry.actorId ? <div className="mt-1 break-all text-muted-foreground">Operator {entry.actorId}</div> : null}
      </td>
    </tr>
  )
}

export default async function SensitiveAuditPage({ searchParams }: PageProps<"/sensitive-audit">) {
  const search = await searchParams
  const bookerId = param(search.bookerId)?.trim() || undefined
  const roleId = param(search.roleId)?.trim() || undefined
  const cursor = param(search.cursor) || undefined
  const input = adminSensitiveAuditInput.safeParse({ bookerId, roleId, cursor })
  let staleCursor = false
  let result = null
  if (input.success) {
    try {
      result = await adminCall((api) => api.admin.sensitiveAudit.list.query(input.data))
    } catch (error) {
      // A page link whose entry is gone: say so instead of showing an empty history.
      if (!(cursor && error instanceof TRPCClientError && error.data?.code === "BAD_REQUEST")) throw error
      staleCursor = true
    }
  }

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-medium">Sensitive-filter audit</h1>
        <p className="max-w-2xl text-xs text-muted-foreground">
          Review sensitive preferences used on briefed roles. A preference is flagged when the same booker applied it, or one of its choices, in two or more projects within {SENSITIVE_AUDIT_REPEAT_WINDOW_DAYS} days. Live counts and ops replays don’t count towards a flag.
        </p>
      </div>
      <form action="/sensitive-audit" className="flex flex-wrap items-end gap-3">
        <Field label="Booker ID" name="bookerId" defaultValue={bookerId} className="w-72 max-w-full" />
        <Field label="Role ID" name="roleId" defaultValue={roleId} className="w-72 max-w-full" />
        <Button type="submit" size="lg">Filter history</Button>
        {bookerId || roleId ? <Link href="/sensitive-audit" className="py-2 text-xs underline underline-offset-4">Clear filters</Link> : null}
        <Link href="/deck" className="py-2 text-xs underline underline-offset-4">Find a booker</Link>
      </form>
      {!input.success ? <ErrorNote>Enter valid IDs or clear the filters to restart.</ErrorNote> : null}
      {staleCursor ? (
        <ErrorNote>
          That page of the audit is no longer available.{" "}
          <Link href={auditHref({ bookerId, roleId })} className="underline underline-offset-4">Start from the newest entries</Link>.
        </ErrorNote>
      ) : null}
      {result ? (
        <>
          {result.entries.length === 0 ? <p className="text-sm text-muted-foreground">No audit entries for these filters.</p> : (
            <TableFrame>
              <thead><tr>
                <th scope="col">When</th><th scope="col">Booker</th><th scope="col">Role and project</th>
                <th scope="col">Preferences</th><th scope="col">Results</th><th scope="col">Source</th>
              </tr></thead>
              <tbody>{result.entries.map((entry) => <AuditRow key={entry.id} entry={entry} />)}</tbody>
            </TableFrame>
          )}
          {cursor || result.nextCursor ? (
            <nav aria-label="Audit history pages" className="flex gap-4 text-sm">
              {cursor ? <Link href={auditHref({ bookerId, roleId })} className="underline underline-offset-4">Newest entries</Link> : null}
              {result.nextCursor ? (
                <Link href={auditHref({ bookerId, roleId, cursor: result.nextCursor })} className="underline underline-offset-4">Older entries</Link>
              ) : null}
            </nav>
          ) : null}
        </>
      ) : null}
    </>
  )
}
