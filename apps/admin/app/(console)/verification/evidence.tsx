import type { ProfessionalQueue } from "@workspace/schema"

type Submission = Pick<ProfessionalQueue["entries"][number], "method" | "reference">

/** What the booker submitted, with a link to check it where one exists. */
export function Evidence({ entry }: { entry: Submission }) {
  const reference = entry.reference
  if (!reference) return <span className="text-muted-foreground">Reference unavailable</span>
  if (entry.method === "work_email") return <span>{reference.replaceAll("_", ".")}</span>

  let href: string | undefined
  if (entry.method === "cac") href = "https://icrp.cac.gov.ng/public-search/"
  else if (/^nm\d{5,12}$/.test(reference)) href = `https://www.imdb.com/name/${reference}/`
  else if (/^tt\d{5,12}$/.test(reference)) href = `https://www.imdb.com/title/${reference}/`
  else if (/^yt-[A-Za-z0-9_-]{11}$/.test(reference)) href = `https://www.youtube.com/watch?v=${reference.slice(3)}`

  return (
    <div className="flex flex-col items-start gap-1">
      <span className="font-mono">{reference}</span>
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-4">
          {entry.method === "cac" ? "Open CAC public search" : "Open public credit"}
        </a>
      ) : null}
    </div>
  )
}
