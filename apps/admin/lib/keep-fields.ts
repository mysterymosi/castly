import { startTransition, type FormEvent } from "react"

/**
 * An `onSubmit` that runs a form's action without React clearing its fields afterwards, so a choice
 * is still there to retry when the action returns an error.
 */
export const keepFields = (action: (data: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault()
  const data = new FormData(event.currentTarget)
  startTransition(() => action(data))
}
