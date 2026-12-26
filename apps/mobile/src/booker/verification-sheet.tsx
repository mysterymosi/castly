import { BottomSheet, RNHostView } from "@expo/ui"
import type { BookerProfileState } from "@workspace/schema"
import { router } from "expo-router"
import { useWindowDimensions, View } from "react-native"

import { Button } from "@/components/ui/button"
import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"

export function VerificationSheet({
  open,
  onClose,
  profile,
  action = "express interest in talent",
}: {
  open: boolean
  onClose: () => void
  profile: BookerProfileState["profile"]
  /** What the booker tried to do, as it reads after "You can". */
  action?: string
}) {
  const { color } = useTokens()
  const { width } = useWindowDimensions()
  const approved = profile?.verificationTier === "professional"

  function continueToVerification() {
    onClose()
    router.push("/booker-verification")
  }

  return (
    <BottomSheet
      isPresented={open}
      onDismiss={onClose}
      containerColor={color.surface}
      contentPadding={0}
    >
      <RNHostView matchContents>
        <View
          className="gap-4 px-5 pt-6 pb-10"
          style={{ width, backgroundColor: color.surface }}
        >
          <Text variant="title">
            {approved ? "Verification approved" : "Verify your booker profile"}
          </Text>
          <Text variant="body" tone="muted">
            {approved
              ? `You can now ${action}.`
              : `You can ${action} once your professional verification is approved.`}
          </Text>
          <Button
            label={approved ? "Done" : "Continue to verification"}
            onPress={approved ? onClose : continueToVerification}
          />
        </View>
      </RNHostView>
    </BottomSheet>
  )
}
