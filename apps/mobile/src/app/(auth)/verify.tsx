import { Redirect, router } from "expo-router"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { Pressable, TextInput, View } from "react-native"

import { authApi } from "@/auth/client"
import { errorMessage, useSession } from "@/auth/session-provider"
import { setActiveMode } from "@/mode/active-mode"
import { Icon } from "@/components/ui/icon"
import { NextBar } from "@/components/ui/next-bar"
import { Screen } from "@/components/ui/screen"
import { ScreenHeader } from "@/components/ui/screen-header"
import { InlineError } from "@/components/ui/states"
import { StepProgress } from "@/components/ui/step-progress"
import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"
import { cn } from "@/lib/cn"
import { haptics } from "@/lib/haptics"

const CODE_LENGTH = 6
/** The API allows one code per address a minute. */
const RESEND_AFTER = 60

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}

/** A hairline row in the help list under the code. */
function HelpRow({ label, onPress, right }: { label: string; onPress?: () => void; right?: ReactNode }) {
  const body = (
    <>
      <Text variant="body-sm" className="flex-1">
        {label}
      </Text>
      {right ?? <Icon name="chevron-right" size={15} tone="textMuted" />}
    </>
  )
  const className = "min-h-[52px] flex-row items-center gap-3 border-b border-border"
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} className={cn(className, "active:opacity-60")}>
      {body}
    </Pressable>
  ) : (
    <View className={className}>{body}</View>
  )
}

export default function VerifyScreen() {
  const { draft, signIn } = useSession()
  const { color } = useTokens()
  const [code, setCode] = useState("")
  const [focused, setFocused] = useState(true)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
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

  function onChange(next: string) {
    const digits = next.replace(/\D/g, "").slice(0, CODE_LENGTH)
    setCode(digits)
    setError(null)
    if (digits.length === CODE_LENGTH) void verify(digits)
  }

  const activeIndex = Math.min(code.length, CODE_LENGTH - 1)

  return (
    <Screen
      scroll
      footerDivider
      header={
        <View className="gap-1 pb-2">
          <ScreenHeader onBack={() => router.back()} backLabel="Back to email" />
          {signingIn ? null : <StepProgress step={3} total={3} className="mx-5" />}
        </View>
      }
      footer={
        <NextBar
          onNext={() => verify()}
          disabled={code.length !== CODE_LENGTH}
          loading={pending}
          label="Verify code"
          note="Check your spam folder if it hasn’t arrived."
          noteIcon={null}
        />
      }
    >
      <View className="gap-7 pt-4">
        <View className="gap-2">
          <Text variant="display-sm">Enter your code</Text>
          {signingIn ? (
            <Text variant="body" tone="muted">
              If there’s a Castly account for <Text variant="body-strong">{draft.email}</Text>, we’ve sent six digits.
            </Text>
          ) : (
            <Text variant="body" tone="muted">
              We sent six digits to <Text variant="body-strong">{draft.email}</Text>.
            </Text>
          )}
        </View>

        <View className="gap-3">
          <Pressable
            accessible={false}
            onPress={() => inputRef.current?.focus()}
            className="relative flex-row gap-2"
          >
            {Array.from({ length: CODE_LENGTH }, (_, index) => {
              const digit = code[index]
              const isActive = focused && index === activeIndex && !pending
              return (
                <View
                  key={index}
                  importantForAccessibility="no-hide-descendants"
                  className={cn(
                    "h-[58px] flex-1 items-center justify-center rounded-[10px] bg-surface",
                    error
                      ? "border-[1.5px] border-dangerText"
                      : isActive
                        ? "border-2 border-text"
                        : digit
                          ? "border border-text"
                          : "border border-border",
                  )}
                >
                  {isActive && !digit ? (
                    <View className="h-[26px] w-0.5 bg-accent" />
                  ) : (
                    <Text variant="title" maxFontSizeMultiplier={1.4}>
                      {digit ?? ""}
                    </Text>
                  )}
                </View>
              )
            })}
            <TextInput
              ref={inputRef}
              value={code}
              onChangeText={onChange}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              autoFocus
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              inputMode="numeric"
              keyboardType="number-pad"
              maxLength={CODE_LENGTH}
              accessibilityLabel="Six-digit verification code"
              accessibilityHint={`Sent to ${draft.email}`}
              caretHidden
              selectionColor={color.focus}
              className="absolute inset-0 text-transparent opacity-0"
            />
          </Pressable>
          {error ? <InlineError message={error} /> : null}
        </View>

        <View className="border-t border-border">
          <HelpRow
            label="Didn’t get it?"
            onPress={wait > 0 ? undefined : () => void resend()}
            right={
              wait > 0 ? (
                <View className="flex-row items-center gap-1.5">
                  <Icon name="clock" size={14} tone="textMuted" />
                  <Text variant="body-sm" tone="muted">
                    Resend in{" "}
                    <Text variant="label" className="tabular-nums">
                      {clock(wait)}
                    </Text>
                  </Text>
                </View>
              ) : (
                <Text variant="label" className="underline">
                  {resending ? "Sending…" : "Resend code"}
                </Text>
              )
            }
          />
          <HelpRow label="Use a different email" onPress={() => router.back()} />
          {signingIn ? (
            <HelpRow
              label="No account yet? Create one"
              onPress={() =>
                router.push({
                  pathname: "/email",
                  params: { mode: "signup", email: draft.email },
                })
              }
            />
          ) : null}
        </View>
      </View>
    </Screen>
  )
}
