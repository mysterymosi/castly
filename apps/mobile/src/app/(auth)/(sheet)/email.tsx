import { emailSchema } from "@workspace/schema"
import { router, useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { Pressable, View } from "react-native"

import { authApi } from "@/auth/client"
import { errorMessage, useSession, type AccountMode } from "@/auth/session-provider"
import { Text } from "@/components/ui/text"
import { haptics } from "@/lib/haptics"
import { AuthStep } from "@/onboarding/auth-step"
import { PillInput } from "@/onboarding/pill-input"

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

/** The side chosen on Welcome, if any. */
function signupIntent(value: string | string[] | undefined): AccountMode | undefined {
  const intent = firstParam(value)
  return intent === "talent" || intent === "booker" ? intent : undefined
}

const titles = { talent: "Join as talent", booker: "Join to book talent" } as const

/** The sheet's first step. Signing in goes straight to the code; signing up asks for a birthday first. */
export default function EmailScreen() {
  const params = useLocalSearchParams<{ mode?: string; intent?: string }>()
  const signingIn = firstParam(params.mode) === "signin"
  const { draft, setDraft } = useSession()
  const intent = signupIntent(params.intent)
  const [email, setEmail] = useState(draft.email)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const valid = emailSchema.safeParse(email).success

  async function next() {
    if (!valid || pending) return
    const normalized = email.trim().toLowerCase()
    setError(null)
    if (!signingIn) {
      setDraft({ email: normalized, dateOfBirth: draft.dateOfBirth, intent })
      router.push("/birthday")
      return
    }
    setPending(true)
    try {
      await authApi.requestOtp({ email: normalized })
      setDraft({ email: normalized })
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
      icon="mail"
      title={signingIn ? "Welcome back" : intent ? titles[intent] : "Create your account"}
      body={signingIn ? "We’ll email you a code. No password needed." : "Start with your email. No password needed."}
      onClose={() => router.back()}
      onNext={() => void next()}
      nextDisabled={!valid}
      pending={pending}
      error={error}
    >
      <PillInput
        label="Email address"
        placeholder="Email address"
        value={email}
        onChangeText={(value) => {
          setEmail(value)
          setError(null)
        }}
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        autoFocus
        inputMode="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => void next()}
      />
      <View className="flex-row items-center justify-center gap-1.5 pt-3">
        <Text variant="body-sm" tone="muted">
          {signingIn ? "New to Castly?" : "Already have an account?"}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setError(null)
            router.setParams({ mode: signingIn ? "signup" : "signin" })
          }}
          hitSlop={8}
          className="min-h-11 justify-center active:opacity-60"
        >
          <Text variant="label">{signingIn ? "Create an account" : "Sign in"}</Text>
        </Pressable>
      </View>
    </AuthStep>
  )
}
