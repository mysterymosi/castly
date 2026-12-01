"use client"

import { Button } from "@workspace/ui/components/button"
import { useActionState } from "react"

import { reviewVerification } from "./actions"

export function ReviewForm({ id, manualReview }: { id: string; manualReview: boolean }) {
  const [error, action, pending] = useActionState<string | null, FormData>(reviewVerification, null)
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="verificationId" value={id} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="decision" value="approve" disabled={pending}>Approve</Button>
        {manualReview ? null : (
          <Button type="submit" name="decision" value="name_mismatch" variant="outline" disabled={pending}>
            Name mismatch
          </Button>
        )}
        <Button type="submit" name="decision" value="insufficient_evidence" variant="destructive" disabled={pending}>
          Reject evidence
        </Button>
      </div>
      {pending ? <p role="status" className="text-muted-foreground">Saving decision…</p> : null}
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
    </form>
  )
}
