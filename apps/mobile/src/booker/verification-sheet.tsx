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
}: {
  open: boolean
  onClose: () => void
  profile: BookerProfileState["profile"]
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
              ? "You can now express interest in talent."
              : "You can express interest once your professional verification is approved."}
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
