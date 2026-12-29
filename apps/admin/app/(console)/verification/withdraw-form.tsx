"use client"

import { Button } from "@workspace/ui/components/button"
import { useActionState } from "react"

import { ErrorNote, SelectField } from "@/components/field"
import { keepFields } from "@/lib/keep-fields"

import { withdrawVerification } from "./actions"
import { withdrawalReasonLabels } from "./reasons"

export function WithdrawForm({ id, name, publishedRoles }: { id: string; name: string; publishedRoles: number }) {
  const [error, action, pending] = useActionState<string | null, FormData>(withdrawVerification, null)
  const roles = publishedRoles === 1 ? "1 published role" : `${publishedRoles} published roles`
  return (
    <form action={action} onSubmit={keepFields(action)} className="flex w-60 flex-col items-start gap-2">
      <input type="hidden" name="verificationId" value={id} />
      <SelectField label="Reason, shown to the booker" name="reason" defaultValue="" required className="w-full">
        <option value="" disabled>
          Choose a reason
        </option>
        {Object.entries(withdrawalReasonLabels).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <p className="text-muted-foreground">
        {publishedRoles > 0 ? `Takes ${roles} off the board and closes` : "Closes"} unanswered interests. This
        can&apos;t be undone; the booker can apply again.
      </p>
      <Button type="submit" variant="destructive" disabled={pending} aria-label={`${pending ? "Withdrawing" : "Withdraw"} verification for ${name}`}>
        {pending ? "Withdrawing…" : "Withdraw"}
      </Button>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </form>
  )
}
