import { useMutation, useQuery } from "@tanstack/react-query"
import {
  professionalMethodLabels,
  professionalMethods,
  professionalVerificationAttemptLimit,
  type ProfessionalVerificationState,
  type ProfessionalWithdrawalReason,
} from "@workspace/schema"
import { router } from "expo-router"
import { useEffect, useState } from "react"
import { View } from "react-native"

import { errorMessage, useSession } from "@/auth/session-provider"
import { Button } from "@/components/ui/button"
import { Chip } from "@/components/ui/chip"
import { Icon } from "@/components/ui/icon"
import { Screen } from "@/components/ui/screen"
import { ScreenHeader } from "@/components/ui/screen-header"
import { ErrorState, InlineError, LoadingState } from "@/components/ui/states"
import { Text } from "@/components/ui/text"
import { TextField } from "@/components/ui/text-field"
import { pushDeviceOptions } from "@/notification/device-query"
import { syncPushDevice } from "@/notification/push"
import { queryClient, trpcQuery } from "@/trpc/query-client"

type Method = keyof typeof professionalMethodLabels
const verification = trpcQuery.booker.professionalVerification

const withdrawalMessages: Record<ProfessionalWithdrawalReason, string> = {
  evidence_not_theirs:
    "We withdrew your verification because the evidence belongs to someone else. Apply again with your own.",
  no_longer_valid:
    "We withdrew your verification because your evidence is no longer valid. Apply again with something current.",
  misconduct:
    "We withdrew your verification because of activity that breaks Castly’s rules. You can apply again, and a reviewer will look at what happened.",
}

export default function BookerVerificationScreen() {
  const { me } = useSession()
  const isBooker = me?.modes.includes("booker") === true
  const profile = useQuery(trpcQuery.booker.getProfile.queryOptions(undefined, { enabled: isBooker }))
  const hasProfile = !!profile.data?.profile
  const review = useQuery(verification.status.queryOptions(undefined, {
    enabled: isBooker && hasProfile,
    refetchOnMount: "always",
  }))
  const state = review.data

  // Ops can approve or withdraw at any time, so the badge elsewhere follows what this screen finds.
  const result = state?.state
  useEffect(() => {
    if (result) void queryClient.invalidateQueries(trpcQuery.booker.getProfile.queryFilter())
  }, [result])

  const error = profile.error ?? review.error
  let content
  if (!isBooker) {
    content = <Text variant="body">Turn on booker mode in Settings to request professional verification.</Text>
  } else if (error && !state) {
    content = <ErrorState
      message={errorMessage(error, "Could not load your verification")}
      onRetry={() => void (profile.error ? profile.refetch() : review.refetch())}
    />
  } else if (profile.data && !hasProfile) {
    content = (
      <View className="gap-4">
        <Text variant="body">Finish your booker profile before submitting for verification.</Text>
        <Button label="Set up booker profile" onPress={() => router.push("/booker-setup")} />
      </View>
    )
  } else if (!state) {
    content = <LoadingState label="Loading verification" />
  } else if (state.state === "not_started" || state.state === "retry") {
    return <VerificationForm review={state} />
  } else {
    const approved = state.state === "approved"
    const manual = state.state === "manual_review"
    content = (
      <View className="gap-4">
        <Text variant="display-sm">{approved ? "You’re verified" : manual ? "In manual review" : "Under review"}</Text>
        <Text variant="body" tone="muted">
          {approved
            ? "You can now express interest in talent, message your matches and publish roles."
            : manual
              ? "A reviewer will look at your submission after three name mismatches."
              : `We’ll review your ${methodNames[state.method ?? "none"]}.`}
        </Text>
        {approved ? null : <ResultAlert userId={me.id} />}
        {error ? <InlineError message={errorMessage(error, "Could not refresh your status")} /> : null}
        <Button
          label={approved ? "Done" : "Check status"}
          loading={review.isFetching}
          onPress={approved ? () => router.back() : () => void review.refetch()}
        />
      </View>
    )
  }
  return (
    <Screen scroll header={header}>
      {content}
    </Screen>
  )
}

/** Mid-sentence names: only the acronym keeps its capitals. */
const methodNames = {
  cac: "CAC registration",
  work_email: "work email",
  production_history: "production credits",
  none: "request",
} as const

/** How the booker will hear the decision: a push, an offer to turn pushes on, or by checking here. */
function ResultAlert({ userId }: { userId: string }) {
  const options = pushDeviceOptions(userId)
  const device = useQuery(options)
  const enable = useMutation({
    mutationFn: () => syncPushDevice(true),
    onSuccess: (status) => queryClient.setQueryData(options.queryKey, status),
  })
  const preferences = useQuery(trpcQuery.notification.preferences.queryOptions())
  const wanted = preferences.data?.find((item) => item.category === "verification")?.enabled === true
  if (wanted && device.data === "registered") {
    return <Text variant="body" tone="muted">We’ll notify you when it’s decided.</Text>
  }
  if (wanted && device.data === "enable") {
    return (
      <View className="gap-2">
        <Button variant="secondary" label="Notify me" loading={enable.isPending} onPress={() => enable.mutate()} />
        {enable.isError ? <InlineError message="Could not turn on notifications. Try again when you’re online." /> : null}
      </View>
    )
  }
  return <Text variant="body" tone="muted">You can check your status here.</Text>
}

const header = <ScreenHeader title="Booker verification" onBack={() => router.back()} backLabel="Back to account" />

function VerificationForm({ review }: { review: ProfessionalVerificationState }) {
  const [method, setMethod] = useState<Method>(review.method === "work_email" && !review.workEmailDomain
    ? "cac"
    : (review.method ?? "cac"))
  const [name, setName] = useState(review.submittedName ?? "")
  const [reference, setReference] = useState("")
  const submit = useMutation(verification.submit.mutationOptions({
    onSuccess(data) {
      queryClient.setQueryData(verification.status.queryKey(), data)
      void queryClient.invalidateQueries(trpcQuery.booker.getProfile.queryFilter())
    },
  }))
  const hasReference = method !== "work_email"
  const ready = name.trim().length >= 2 && (hasReference ? !!reference.trim() : !!review.workEmailDomain)
  const limit = professionalVerificationAttemptLimit

  function chooseMethod(next: Method) {
    setMethod(next)
    setReference("")
    submit.reset()
  }

  return (
    <Screen
      scroll
      header={header}
      footerDivider
      footer={
        <Button
          label="Submit for review"
          loading={submit.isPending}
          disabled={!ready}
          onPress={() => submit.mutate(method === "work_email"
            ? { method, submittedName: name }
            : { method, submittedName: name, reference })}
        />
      }
    >
      <View className="gap-6 pt-2">
        <View className="gap-2">
          <Text variant="display-sm">Verify your booker profile</Text>
          <Text variant="body" tone="muted">Choose how to show your professional work. Verification is free.</Text>
        </View>
        {review.withdrawalReason ? (
          <InlineError message={`${withdrawalMessages[review.withdrawalReason]} Any roles you published are off the open-roles board. You can publish them again once you’re verified.`} />
        ) : review.reviewReason === "name_mismatch" ? (
          <InlineError message={`The name didn’t match your evidence. Enter it exactly as shown, including spacing and name order. ${review.attemptsRemaining} of ${limit} attempts left.`} />
        ) : review.reviewReason === "insufficient_evidence" ? (
          <InlineError message="We couldn’t confirm your professional work from that submission. Try a clearer reference or a different method." />
        ) : null}
        {review.attemptsRemaining === 0 ? (
          <Text variant="footnote" tone="muted">Your next submission will go straight to manual review.</Text>
        ) : null}
        <View className="gap-2.5">
          <Text variant="caption" tone="muted">Method</Text>
          <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
            {professionalMethods.map((option) => (
              <Chip
                key={option}
                size="lg"
                label={professionalMethodLabels[option]}
                selected={method === option}
                accessibilityRole="radio"
                accessibilityState={{ checked: method === option }}
                disabled={submit.isPending || (option === "work_email" && !review.workEmailDomain)}
                onPress={() => chooseMethod(option)}
              />
            ))}
          </View>
          {review.workEmailDomain ? null : (
            <Text variant="footnote" tone="muted">
              Work email needs a company sign-in email. Personal addresses like Gmail or Yahoo can’t be used.
            </Text>
          )}
        </View>
        <TextField
          label={method === "cac" ? "Registered name" : method === "work_email" ? "Company name" : "Name in the credits"}
          hint={method === "cac" ? "Exactly as it appears in the CAC register." : undefined}
          value={name}
          onChangeText={setName}
          editable={!submit.isPending}
          autoCapitalize="words"
          maxLength={120}
        />
        {hasReference ? (
          <TextField
            label={method === "cac" ? "CAC registration number" : "Public credit link"}
            hint={method === "cac" ? "For example, RC123456." : "Use a public IMDb credit page or YouTube video where your work is credited."}
            value={reference}
            onChangeText={setReference}
            editable={!submit.isPending}
            autoCapitalize={method === "cac" ? "characters" : "none"}
            autoCorrect={false}
            keyboardType={method === "cac" ? "default" : "url"}
            maxLength={method === "cac" ? 40 : 500}
          />
        ) : (
          <Text variant="body" tone="muted">We’ll review the domain on your verified sign-in email ({review.workEmailDomain}).</Text>
        )}
        {submit.error ? <InlineError message={errorMessage(submit.error, "Could not submit your verification")} /> : null}
        <View className="flex-row items-start gap-3">
          <Icon name="verified" size={17} tone="text" />
          <Text variant="footnote" tone="muted" className="flex-1">
            Once verified, talent see <Text variant="footnote" tone="default">Professionally verified</Text> on every interest you send.
          </Text>
        </View>
      </View>
    </Screen>
  )
}
