import { useMutation, useQuery } from "@tanstack/react-query"
import {
  professionalMethodLabels,
  professionalMethods,
  professionalVerificationAttemptLimit,
  type ProfessionalVerificationState,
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
import { queryClient, trpcQuery } from "@/trpc/query-client"

type Method = keyof typeof professionalMethodLabels
const verification = trpcQuery.booker.professionalVerification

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

  useEffect(() => {
    if (state?.state === "approved") {
      void queryClient.invalidateQueries(trpcQuery.booker.getProfile.queryFilter())
    }
  }, [state?.state])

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
            ? "You can now express interest in talent and message your matches."
            : manual
              ? "A reviewer will look at your submission after three name mismatches. You can check your status here."
              : `We’ll review your ${state.method ? professionalMethodLabels[state.method].toLowerCase() : "request"}. You can check your status here.`}
        </Text>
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
          variant="inverse"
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
        {review.reviewReason === "name_mismatch" ? (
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
