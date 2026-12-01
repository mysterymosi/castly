import { BottomSheet, RNHostView } from "@expo/ui"
import { useMutation } from "@tanstack/react-query"
import type { BookerProfileState } from "@workspace/schema"
import { useWindowDimensions, View } from "react-native"

import { errorMessage } from "@/auth/session-provider"
import { Button } from "@/components/ui/button"
import { InlineError } from "@/components/ui/states"
import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"
import { queryClient, trpcQuery } from "@/trpc/query-client"

export function VerificationSheet({
  open,
  onClose,
  profile,
}: {
  open: boolean
  onClose: () => void
  profile: BookerProfileState["profile"]
}) {
  const { color } = useTokens()
  const { width } = useWindowDimensions()
  const request = useMutation(
    trpcQuery.booker.submitVerification.mutationOptions({
      onSuccess: (data) => queryClient.setQueryData(trpcQuery.booker.getProfile.queryKey(), data),
    })
  )
  const approved = profile?.verificationTier === "professional"
  const pending = profile?.professionalVerificationPending === true

  function close() {
    request.reset()
    onClose()
  }

  return (
    <BottomSheet
      isPresented={open}
      onDismiss={close}
      containerColor={color.surface}
      contentPadding={0}
    >
      <RNHostView matchContents>
        <View
          className="gap-4 px-5 pt-6 pb-10"
          style={{ width, backgroundColor: color.surface }}
        >
          <Text variant="title">
            {approved ? "Verification approved" : pending ? "Verification requested" : "Verify your booker profile"}
          </Text>
          <Text variant="body" tone="muted">
            {approved
              ? "You can now express interest in talent."
              : pending
                ? "You can express interest once your verification is approved."
                : "Request professional verification to express interest in talent."}
          </Text>
          {request.error ? (
            <InlineError message={errorMessage(request.error, "Could not request verification")} />
          ) : null}
          <Button
            label={approved || pending ? "Done" : "Request verification"}
            loading={request.isPending}
            onPress={approved || pending ? close : () => request.mutate()}
          />
        </View>
      </RNHostView>
    </BottomSheet>
  )
}
