import { Button } from "@workspace/ui/components/button"
import { professionalMethodLabels, type ProfessionalApproval } from "@workspace/schema"
import Link from "next/link"

import { TableFrame } from "@/components/deck-parts"
import { Field } from "@/components/field"
import { adminCall } from "@/lib/api"
import { dateTime } from "@/lib/format"

import { Evidence } from "./evidence"
import { withdrawalReasonLabels } from "./reasons"
import { WithdrawForm } from "./withdraw-form"

type View = "verified" | "withdrawn"

function pageHref(view: View, query: string | undefined, page: number) {
  const params = new URLSearchParams({ view })
  if (query) params.set("q", query)
  if (page > 0) params.set("page", String(page))
  return `/verification?${params}`
}

const nameOf = (entry: ProfessionalApproval) =>
  entry.submittedName ?? entry.companyName ?? entry.signInEmail ?? "Name unavailable"

function Decision({ at, by }: { at: string; by: string | null }) {
  return (
    <>
      <time dateTime={at}>{dateTime(at)}</time>
      <span className="break-all text-muted-foreground">by {by ?? "an unknown admin"}</span>
    </>
  )
}

/** Verified bookers, or withdrawn approvals, with a search over both. */
export async function Approvals({ view, query, page }: { view: View; query?: string; page: number }) {
  const { entries, hasMore } = await adminCall((api) => api.admin.verification.approvals.query({ view, query, page }))
  const empty = page
    ? "Nothing on this page."
    : query
      ? `No booker matches “${query}”.`
      : view === "verified"
        ? "No bookers are verified."
        : "No approvals have been withdrawn."

  return (
    <>
      <form className="flex max-w-md items-end gap-2">
        <input type="hidden" name="view" value={view} />
        <Field
          key={`${view}:${query ?? ""}`}
          label="Booker"
          name="q"
          defaultValue={query}
          placeholder="Name, company or email"
          className="flex-1"
          minLength={2}
          maxLength={120}
        />
        <Button type="submit" size="lg">
          Search
        </Button>
      </form>
      {entries.length ? (
        <TableFrame>
          <thead>
            <tr>
              <th scope="col">Booker</th>
              <th scope="col">Evidence</th>
              <th scope="col">Approved</th>
              <th scope="col">{view === "verified" ? "Withdraw verification" : "Withdrawn"}</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td>
                  <div className="flex flex-col gap-1">
                    <span className="font-medium">{nameOf(entry)}</span>
                    {entry.submittedName && entry.companyName && entry.companyName !== entry.submittedName ? (
                      <span className="text-muted-foreground">{entry.companyName}</span>
                    ) : null}
                    <span className="font-mono break-all">{entry.signInEmail ?? "No sign-in email"}</span>
                  </div>
                </td>
                <td>
                  <div className="flex flex-col gap-1">
                    <span className="font-medium">{professionalMethodLabels[entry.method]}</span>
                    <Evidence entry={entry} />
                  </div>
                </td>
                <td>
                  <div className="flex flex-col gap-1">
                    <Decision at={entry.approvedAt} by={entry.approvedBy} />
                  </div>
                </td>
                <td>
                  {entry.withdrawal ? (
                    <div className="flex flex-col gap-1">
                      <span className="font-medium">{withdrawalReasonLabels[entry.withdrawal.reason]}</span>
                      <Decision at={entry.withdrawal.withdrawnAt} by={entry.withdrawal.withdrawnBy} />
                    </div>
                  ) : (
                    <WithdrawForm id={entry.id} name={nameOf(entry)} publishedRoles={entry.publishedRoles} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
      ) : (
        <p className="rounded-lg border px-4 py-6 text-sm text-muted-foreground">{empty}</p>
      )}
      {page > 0 || hasMore ? (
        <nav aria-label="Booker pages" className="flex gap-4 text-xs">
          {page > 0 ? <Link className="underline underline-offset-4" href={pageHref(view, query, page - 1)}>Previous</Link> : null}
          {hasMore ? <Link className="underline underline-offset-4" href={pageHref(view, query, page + 1)}>Next</Link> : null}
        </nav>
      ) : null}
    </>
  )
}
