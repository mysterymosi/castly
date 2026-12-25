import { Redirect, router } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { Pressable, View, type TextInput } from "react-native"

import { authApi } from "@/auth/client"
import { errorMessage, useSession } from "@/auth/session-provider"
import { Text } from "@/components/ui/text"
import { haptics } from "@/lib/haptics"
import { setActiveMode } from "@/mode/active-mode"
import { AuthStep } from "@/onboarding/auth-step"
import { CodeField } from "@/onboarding/code-field"

const CODE_LENGTH = 6
/** The API allows one code per address a minute. */
const RESEND_AFTER = 60

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}

/** The last step: the sixth digit submits. */
export default function VerifyScreen() {
  const { draft, signIn } = useSession()
  const [code, setCode] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [failures, setFailures] = useState(0)
  const [wait, setWait] = useState(RESEND_AFTER)
  const [resending, setResending] = useState(false)
  const inputRef = useRef<TextInput>(null)

  useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  if (!draft.email) return <Redirect href="/email" />

  const signingIn = !draft.dateOfBirth

  async function verify(token = code) {
    if (token.length !== CODE_LENGTH || pending) return
    setPending(true)
    setError(null)
    try {
      const session = await authApi.verifyOtp({
        email: draft.email,
        token,
        ...(draft.dateOfBirth ? { dateOfBirth: draft.dateOfBirth } : {}),
      })
      haptics.success()
      // Open on the side chosen on Welcome: remembered before the guard swaps to the tabs.
      if (draft.intent) setActiveMode(draft.intent)
      await signIn(session, draft.intent)
    } catch (caught) {
      haptics.error()
      setError(errorMessage(caught, "That code is invalid or has expired."))
      setFailures((n) => n + 1)
      setCode("")
      inputRef.current?.focus()
    } finally {
      setPending(false)
    }
  }

  async function resend() {
    if (wait > 0 || resending) return
    setResending(true)
    setError(null)
    try {
      await authApi.requestOtp({
        email: draft.email,
        ...(draft.dateOfBirth ? { dateOfBirth: draft.dateOfBirth } : {}),
      })
      haptics.success()
      setCode("")
      setWait(RESEND_AFTER)
    } catch (caught) {
      haptics.error()
      setError(errorMessage(caught, "Could not send a new code"))
    } finally {
      setResending(false)
    }
  }

  return (
    <AuthStep
      icon="passcode"
      title="Enter your code"
      body={
        <>
          {/* Signing in never says whether the account exists. */}
          {signingIn ? "If you have an account, we sent six digits to " : "We sent six digits to "}
          <Text variant="body-strong">{draft.email}</Text>.
        </>
      }
      onBack={() => router.back()}
      onNext={() => void verify()}
      nextDisabled={code.length !== CODE_LENGTH}
      pending={pending}
      error={error}
    >
      <CodeField
        ref={inputRef}
        length={CODE_LENGTH}
        value={code}
        onChange={(digits) => {
          setCode(digits)
          if (digits) setError(null)
          if (digits.length === CODE_LENGTH) void verify(digits)
        }}
        failures={failures}
        accessibilityHint={`Sent to ${draft.email}`}
      />
      <View className="items-center pt-3">
        {wait > 0 ? (
          <View className="min-h-11 justify-center">
            <Text variant="body-sm" tone="muted" className="tabular-nums">
              Didn’t get it? Resend in {clock(wait)}
            </Text>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            disabled={resending}
            onPress={() => void resend()}
            className="min-h-11 justify-center px-3 active:opacity-60"
          >
            <Text variant="label">{resending ? "Sending…" : "Resend code"}</Text>
          </Pressable>
        )}
        {signingIn ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.dismissTo({ pathname: "/email", params: { mode: "signup" } })}
            className="min-h-11 justify-center px-3 active:opacity-60"
          >
            <Text variant="body-sm" tone="muted">
              No account yet? <Text variant="label">Create one</Text>
            </Text>
          </Pressable>
        ) : null}
      </View>
    </AuthStep>
  )
}
