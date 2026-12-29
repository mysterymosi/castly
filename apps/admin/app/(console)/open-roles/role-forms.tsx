"use client"

import { Button } from "@workspace/ui/components/button"
import { useActionState } from "react"

import { ErrorNote, SelectField } from "@/components/field"
import { keepFields } from "@/lib/keep-fields"

import { allowRole, removeRole } from "./actions"
import { removalReasonLabels } from "./reasons"

export function RemoveForm({ id, name }: { id: string; name: string }) {
  const [error, action, pending] = useActionState<string | null, FormData>(removeRole, null)
  return (
    <form action={action} onSubmit={keepFields(action)} className="flex w-52 flex-col items-start gap-2">
      <input type="hidden" name="roleId" value={id} />
      <SelectField label="Reason" name="reason" defaultValue="" required className="w-full">
        <option value="" disabled>
          Choose a reason
        </option>
        {Object.entries(removalReasonLabels).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      <Button type="submit" variant="destructive" disabled={pending} aria-label={`${pending ? "Taking down" : "Take down"} ${name}`}>
        {pending ? "Taking down…" : "Take down"}
      </Button>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </form>
  )
}

export function AllowForm({ id, name }: { id: string; name: string }) {
  const [error, action, pending] = useActionState<string | null, FormData>(allowRole, null)
  return (
    <form action={action} className="flex w-52 flex-col items-start gap-2">
      <input type="hidden" name="roleId" value={id} />
      <Button type="submit" variant="outline" disabled={pending} aria-label={pending ? `Allowing ${name} again` : `Allow ${name} again`}>
        {pending ? "Saving…" : "Allow again"}
      </Button>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </form>
  )
}
