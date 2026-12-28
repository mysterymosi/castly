import { adminOpenRolesInput, type AdminOpenRole } from "@workspace/schema"
import type { Metadata } from "next"
import Link from "next/link"

import { TableFrame } from "@/components/deck-parts"
import { adminCall } from "@/lib/api"
import { dateTime, param } from "@/lib/format"

import { removalReasonLabels } from "./reasons"
import { AllowForm, RemoveForm } from "./role-forms"

export const metadata: Metadata = { title: "Open roles · Castly ops" }

type View = "published" | "removed"

const views: { view: View; label: string }[] = [
  { view: "published", label: "Published" },
  { view: "removed", label: "Taken down" },
]

function pageHref(view: View, page = 0) {
  return page > 0 ? `/open-roles?view=${view}&page=${page}` : `/open-roles?view=${view}`
}

function Tag({ children }: { children: React.ReactNode }) {
  return <span className="w-fit rounded border px-1.5 py-0.5 text-[11px] font-medium">{children}</span>
}

function Booker({ booker }: { booker: AdminOpenRole["booker"] }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="font-medium">{booker.companyName ?? "No company name"}</span>
      <span className="font-mono break-all">{booker.email ?? "No sign-in email"}</span>
      {!booker.verified ? <Tag>Not verified now</Tag> : booker.email ? (
        <Link
          href={`/verification?view=verified&q=${encodeURIComponent(booker.email)}`}
          className="w-fit underline underline-offset-4"
        >
          Review verification
        </Link>
      ) : null}
    </div>
  )
}

function Status({ role }: { role: AdminOpenRole }) {
  if (role.removal) {
    return (
      <div className="flex flex-col gap-1">
        <span className="font-medium">{removalReasonLabels[role.removal.reason]}</span>
        <time dateTime={role.removal.removedAt}>{dateTime(role.removal.removedAt)}</time>
        <span className="break-all text-muted-foreground">by {role.removal.removedBy ?? "a former admin"}</span>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-1">
      {role.publishedAt ? <time dateTime={role.publishedAt}>{dateTime(role.publishedAt)}</time> : null}
      {role.editedSincePublish ? <Tag>Edited since</Tag> : null}
      {role.visible ? null : <Tag>Hidden from talent now</Tag>}
    </div>
  )
}

export default async function OpenRolesPage({ searchParams }: PageProps<"/open-roles">) {
  const raw = await searchParams
  const rawPage = param(raw.page)
  const parsed = adminOpenRolesInput.safeParse({
    view: param(raw.view) ?? "published",
    page: rawPage === undefined ? undefined : Number(rawPage),
  })
  const { view, page } = parsed.success ? parsed.data : { view: "published" as const, page: 0 }
  const { entries, hasMore } = await adminCall((api) => api.admin.openRoles.list.query({ view, page }))

  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="text-lg font-medium">Open roles</h1>
        <p className="max-w-2xl text-xs text-muted-foreground">
          {view === "published"
            ? "Briefs on the open-roles board, latest change first. Take down any that ask talent to pay, or ask about religion, health, disability, marital status, sexual orientation, pregnancy or HIV status. A character having one of these is fine. The project stays, and the booker sees the reason."
            : "Roles taken off the board. Allowing one again lets the booker publish it; it does not go back up by itself."}
        </p>
      </header>
      <nav aria-label="Open role lists" className="flex gap-4 text-sm">
        {views.map((item) => (
          <Link
            key={item.view}
            href={pageHref(item.view)}
            aria-current={item.view === view ? "page" : undefined}
            className="text-muted-foreground underline-offset-8 hover:text-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground aria-[current=page]:underline"
          >
            {item.label}
          </Link>
        ))}
      </nav>
      {entries.length ? (
        <TableFrame>
          <thead>
            <tr>
              <th scope="col">Role and brief</th>
              <th scope="col">Booker</th>
              <th scope="col">{view === "published" ? "Published" : "Taken down"}</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((role) => (
              <tr key={role.id}>
                <td className="min-w-72">
                  <div className="flex max-w-prose flex-col gap-1">
                    <span className="font-medium">{role.name}</span>
                    <span className="text-muted-foreground">
                      {[role.categoryName ?? "No category", role.cityName ?? "No location"].join(" · ")}
                    </span>
                    <p className="text-sm break-words whitespace-pre-wrap">{role.brief ?? "No brief"}</p>
                  </div>
                </td>
                <td className="min-w-48"><Booker booker={role.booker} /></td>
                <td><Status role={role} /></td>
                <td>
                  {role.removal ? <AllowForm id={role.id} name={role.name} /> : <RemoveForm id={role.id} name={role.name} />}
                </td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
      ) : (
        <p className="rounded-lg border px-4 py-6 text-sm text-muted-foreground">
          {page ? "Nothing on this page." : view === "published" ? "No roles are on the board." : "No roles have been taken down."}
        </p>
      )}
      {page > 0 || hasMore ? (
        <nav aria-label="Open role pages" className="flex gap-4 text-xs">
          {page > 0 ? <Link className="underline underline-offset-4" href={pageHref(view, page - 1)}>Previous</Link> : null}
          {hasMore ? <Link className="underline underline-offset-4" href={pageHref(view, page + 1)}>Next</Link> : null}
        </nav>
      ) : null}
    </>
  )
}
