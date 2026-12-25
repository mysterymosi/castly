import { dateOfBirthSchema } from "@workspace/schema"
import { Redirect, router } from "expo-router"
import { useState } from "react"

import { authApi } from "@/auth/client"
import { errorMessage, useSession } from "@/auth/session-provider"
import { haptics } from "@/lib/haptics"
import { AuthStep } from "@/onboarding/auth-step"
import { PillInput } from "@/onboarding/pill-input"

/** Formats raw digits as YYYY-MM-DD while typing. */
function formatDateOfBirth(input: string) {
  const digits = input.replace(/\D/g, "").slice(0, 8)
  if (digits.length <= 4) return digits
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`
}

function dobProblem(value: string) {
  if (!dateOfBirthSchema.safeParse(value).success) return "That date doesn’t look right"
  const [, month, day] = value.split("-").map(Number)
  if (!month || month > 12 || !day || day > 31) return "That date doesn’t look right"
  return null
}

/** Sign-up only: Castly is 18+, and the API checks this before it sends a code. */
export default function BirthdayScreen() {
  const { draft, setDraft } = useSession()
  const [dateOfBirth, setDateOfBirth] = useState(draft.dateOfBirth ?? "")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const complete = dateOfBirth.length === 10
  const problem = complete ? dobProblem(dateOfBirth) : null
  const valid = complete && !problem

  if (!draft.email) return <Redirect href="/email" />

  async function next() {
    if (!valid || pending) return
    setPending(true)
    setError(null)
    try {
      await authApi.requestOtp({ email: draft.email, dateOfBirth })
      setDraft({ ...draft, dateOfBirth })
      haptics.success()
      router.push("/verify")
    } catch (caught) {
      haptics.error()
      setError(errorMessage(caught, "Could not send a code"))
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthStep
      icon="calendar"
      title="When’s your birthday?"
      body="Castly is for people 18 and older. Your birthday is never shown to anyone."
      onBack={() => router.back()}
      onNext={() => void next()}
      nextDisabled={!valid}
      pending={pending}
      error={error}
    >
      <PillInput
        label="Date of birth"
        hint="Year, month, day"
        error={problem}
        placeholder="YYYY-MM-DD"
        value={dateOfBirth}
        onChangeText={(value) => {
          setDateOfBirth(formatDateOfBirth(value))
          setError(null)
        }}
        autoComplete="birthdate-full"
        autoFocus
        inputMode="numeric"
        keyboardType="number-pad"
        maxLength={10}
      />
    </AuthStep>
  )
}
