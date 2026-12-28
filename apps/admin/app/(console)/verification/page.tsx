import {
  professionalApprovalsInput,
  professionalMethodLabels,
  professionalQueueInput,
  type ProfessionalQueue,
} from "@workspace/schema"
import type { Metadata } from "next"
import Link from "next/link"

import { TableFrame } from "@/components/deck-parts"
import { adminCall } from "@/lib/api"
import { dateTime, param } from "@/lib/format"

import { Approvals } from "./approvals"
import { Evidence } from "./evidence"
import { QueueAge } from "./queue-age"
import { withdrawalReasonLabels } from "./reasons"
import { ReviewForm } from "./review-form"

export const metadata: Metadata = { title: "Booker verification · Castly ops" }

type Entry = ProfessionalQueue["entries"][number]

/** Whole days, hours or minutes: enough to compare waits at a glance. */
function duration(totalSeconds: number) {
  const days = Math.floor(totalSeconds / 86400)
  if (days > 0) return `${days}d ${Math.floor(totalSeconds / 3600) % 24}h`
  const hours = Math.floor(totalSeconds / 3600)
  if (hours > 0) return `${hours}h ${Math.floor(totalSeconds / 60) % 60}m`
  return `${Math.max(1, Math.floor(totalSeconds / 60))}m`
}

function accountAge(createdAt: string, measuredAt: string) {
  const days = Math.floor((Date.parse(measuredAt) - Date.parse(createdAt)) / 86_400_000)
  if (days < 1) return "Account created today"
  return `Account ${days} ${days === 1 ? "day" : "days"} old`
}

/**
 * Who is submitting. Public evidence like a CAC number or an IMDb credit can be real and still
 * belong to someone else, so the reviewer compares it with the account behind the request.
 */
function Applicant({ entry, measuredAt }: { entry: Entry; measuredAt: string }) {
  return (
    <div className="flex flex-col gap-1">
      {entry.signInEmail ? (
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-mono break-all">{entry.signInEmail}</span>
          {entry.freeMail ? (
            <span className="rounded border px-1.5 py-0.5 text-[11px] font-medium">Free mail</span>
          ) : null}
        </span>
      ) : (
        <span className="text-muted-foreground">No sign-in email</span>
      )}
      <span className="text-muted-foreground">
        {entry.phoneConfirmed ? "Phone confirmed" : "No confirmed phone"}
        {" · "}
        {accountAge(entry.accountCreatedAt, measuredAt)}
      </span>
    </div>
  )
}

const views = [
  { view: "waiting", label: "Waiting", href: "/verification" },
  { view: "verified", label: "Verified", href: "/verification?view=verified" },
  { view: "withdrawn", label: "Withdrawn", href: "/verification?view=withdrawn" },
] as const

const descriptions = {
  waiting: "Professional submissions, oldest first.",
  verified: "Bookers who can contact talent and publish roles, latest approval first.",
  withdrawn: "Approvals ops have withdrawn, latest first. A booker here may have been approved again since.",
}

/** Waiting for review by default; the other two views list approvals. */
export default async function VerificationPage({ searchParams }: PageProps<"/verification">) {
  const raw = await searchParams
  const rawPage = param(raw.page)
  const page = rawPage === undefined ? undefined : Number(rawPage)
  const query = param(raw.q)?.trim()
  const approvals = professionalApprovalsInput.safeParse({
    view: param(raw.view),
    // One character is too short to search for, so it lists everyone.
    query: query && query.length >= 2 ? query : undefined,
    page,
  })
  const queueParams = professionalQueueInput.safeParse({ page })
  const view = approvals.success ? approvals.data.view : "waiting"

  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="text-lg font-medium">Booker verification</h1>
        <p className="text-xs text-muted-foreground">{descriptions[view]}</p>
      </header>
      <nav aria-label="Verification lists" className="flex gap-4 text-sm">
        {views.map((item) => (
          <Link
            key={item.view}
            href={item.href}
            aria-current={item.view === view ? "page" : undefined}
            className="text-muted-foreground underline-offset-8 hover:text-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground aria-[current=page]:underline"
          >
            {item.label}
          </Link>
        ))}
      </nav>
      {approvals.success ? <Approvals {...approvals.data} /> : <Queue page={queueParams.success ? queueParams.data.page : 0} />}
    </>
  )
}

async function Queue({ page }: { page: number }) {
  const queue = await adminCall((api) => api.admin.verification.queue.query({ page }))

  return (
    <>
      <dl className="flex flex-wrap gap-x-10 gap-y-4 rounded-lg border px-4 py-3">
        <div className="flex flex-col gap-1">
          <dt className="text-xs text-muted-foreground">Awaiting review</dt>
          <dd className="text-lg font-medium tabular-nums">{queue.pendingCount}</dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-xs text-muted-foreground">
            Median time to decision · last {queue.decisionWindowDays} days
          </dt>
          <dd className="text-lg font-medium tabular-nums">
            {queue.medianDecisionSeconds === null ? "—" : duration(queue.medianDecisionSeconds)}
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {queue.decidedCount} {queue.decidedCount === 1 ? "decision" : "decisions"}
            </span>
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-xs text-muted-foreground">Median time waiting now</dt>
          <dd className="text-lg font-medium">
            {queue.medianAgeSeconds === null ? "—" : (
              <QueueAge key={queue.measuredAt} initialSeconds={queue.medianAgeSeconds} />
            )}
          </dd>
        </div>
      </dl>
      {queue.entries.length ? (
        <TableFrame>
          <thead>
            <tr>
              <th scope="col">Submitted name</th>
              <th scope="col">Account</th>
              <th scope="col">Evidence</th>
              <th scope="col">Received</th>
              <th scope="col">Decision</th>
            </tr>
          </thead>
          <tbody>
            {queue.entries.map((entry) => (
              <tr key={entry.id}>
                <td>
                  <div className="flex flex-col gap-1">
                    <span className="font-medium">{entry.submittedName ?? entry.companyName ?? "Name unavailable"}</span>
                    {entry.companyName && entry.companyName !== entry.submittedName && entry.submittedName ? (
                      <span className="text-muted-foreground">{entry.companyName}</span>
                    ) : null}
                    {entry.manualReview ? <span className="font-medium">Manual review · three name mismatches</span> : null}
                    {entry.previousWithdrawal ? (
                      <span className="font-medium">
                        Verification withdrawn {dateTime(entry.previousWithdrawal.withdrawnAt)} ·{" "}
                        {withdrawalReasonLabels[entry.previousWithdrawal.reason]}
                      </span>
                    ) : null}
                  </div>
                </td>
                <td><Applicant entry={entry} measuredAt={queue.measuredAt} /></td>
                <td>
                  <div className="flex flex-col gap-1">
                    <span className="font-medium">{professionalMethodLabels[entry.method]}</span>
                    <Evidence entry={entry} />
                  </div>
                </td>
                <td><time dateTime={entry.submittedAt}>{dateTime(entry.submittedAt)}</time></td>
                <td><ReviewForm id={entry.id} manualReview={entry.manualReview} /></td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
      ) : (
        <p className="rounded-lg border px-4 py-6 text-sm text-muted-foreground">
          {page ? "No submissions on this page." : "No professional submissions are waiting for review."}
        </p>
      )}
      {page > 0 || queue.hasMore ? (
        <nav aria-label="Verification queue pages" className="flex gap-4 text-xs">
          {page > 0 ? <Link className="underline underline-offset-4" href={`/verification?page=${page - 1}`}>Previous</Link> : null}
          {queue.hasMore ? <Link className="underline underline-offset-4" href={`/verification?page=${page + 1}`}>Next</Link> : null}
        </nav>
      ) : null}
    </>
  )
}
