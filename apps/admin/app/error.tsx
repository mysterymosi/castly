"use client"

import { Button } from "@workspace/ui/components/button"

/**
 * Any page that fails to load, most often because the API can't be reached. An action's page
 * re-renders with its answer, so an outage during one ends up here too.
 */
export default function ErrorPage({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main role="alert" className="flex min-h-svh flex-col items-start gap-4 px-6 py-6">
      <div className="flex max-w-prose flex-col gap-1">
        <h1 className="text-lg font-medium">This page couldn&apos;t load</h1>
        <p className="text-sm text-muted-foreground">
          Castly may be unavailable. If you were making a change, check whether it was saved once the page is back.
        </p>
      </div>
      <Button onClick={() => retry()}>Try again</Button>
    </main>
  )
}
