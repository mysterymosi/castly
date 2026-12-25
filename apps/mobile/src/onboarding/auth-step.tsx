import { useEffect, type ReactNode } from "react"
import {
  AccessibilityInfo,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
} from "react-native"
import Animated, { FadeInUp, FadeOutUp } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { Button } from "@/components/ui/button"
import { Icon, type IconName } from "@/components/ui/icon"
import { IconButton } from "@/components/ui/icon-button"
import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"

type AuthStepProps = {
  icon: IconName
  title: string
  body: ReactNode
  /** The field, and anything under it. */
  children: ReactNode
  /** First step of the sheet: a grabber and a close button. Later steps get a back button. */
  onClose?: () => void
  onBack?: () => void
  onNext: () => void
  nextDisabled: boolean
  pending: boolean
  /** A failed request, dropped in as a banner over the header. */
  error: string | null
}

/** One step of the sign-in sheet: icon, title and field centred, Next riding the keyboard. */
export function AuthStep({
  icon,
  title,
  body,
  children,
  onClose,
  onBack,
  onNext,
  nextDisabled,
  pending,
  error,
}: AuthStepProps) {
  const insets = useSafeAreaInsets()
  const { color } = useTokens()
  const top = Math.max(insets.top, 12)
  const foot = Math.max(insets.bottom, 16)

  return (
    <View className="flex-1 bg-bg">
      <KeyboardAvoidingView
        behavior="padding"
        // The footer already clears the home indicator; don't count that twice above the keyboard.
        keyboardVerticalOffset={16 - foot}
        style={{ flex: 1 }}
      >
        <ScrollView
          className="flex-1"
          contentContainerClassName="items-center px-6 pb-6"
          contentContainerStyle={{ paddingTop: top + 56 }}
          alwaysBounceVertical={false}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View className="h-14 w-14 items-center justify-center rounded-pill bg-surfaceMuted">
            <Icon name={icon} size={28} tone="textMuted" weight="regular" />
          </View>
          <Text variant="title" className="pt-5 text-center">
            {title}
          </Text>
          <Text variant="body" tone="muted" className="pt-1.5 text-center">
            {body}
          </Text>
          <View className="w-full items-center pt-7">{children}</View>
        </ScrollView>
        <View className="px-5 pt-2" style={{ paddingBottom: foot }}>
          <Button
            label="Next"
            onPress={onNext}
            disabled={nextDisabled || pending}
            accessibilityState={{ disabled: nextDisabled || pending, busy: pending }}
          />
          {/* Beside the label, not instead of it, so the button keeps its shape while it waits. */}
          {pending ? (
            <View className="absolute left-10 top-2 h-[54px] justify-center" pointerEvents="none">
              <ActivityIndicator color={color.onInverse} />
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>

      {onClose ? (
        <>
          <View
            className="absolute h-[5px] w-11 self-center rounded-pill bg-border"
            style={{ top: top + 2 }}
          />
          <View className="absolute right-4" style={{ top: top + 2 }}>
            <IconButton icon="close" variant="glass" accessibilityLabel="Close" onPress={onClose} />
          </View>
        </>
      ) : null}
      {onBack ? (
        <View className="absolute left-4" style={{ top: top + 2 }}>
          <IconButton icon="chevron-left" variant="glass" accessibilityLabel="Back" onPress={onBack} />
        </View>
      ) : null}
      {error ? <Banner key={error} message={error} top={top} /> : null}
    </View>
  )
}

function Banner({ message, top }: { message: string; top: number }) {
  useEffect(() => {
    // iOS has no live regions.
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message)
  }, [message])

  return (
    // Inset past the round buttons in the corners, which stay in reach while it shows.
    <View className="absolute left-0 right-0 items-center px-[68px]" style={{ top: top + 4 }} pointerEvents="none">
      <Animated.View
        entering={FadeInUp.duration(220)}
        exiting={FadeOutUp.duration(160)}
        style={{ maxWidth: "100%" }}
      >
        <View
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          className="flex-row items-center gap-2.5 rounded-[22px] bg-danger px-4 py-2.5"
        >
          <Icon name="warning" size={18} tone="onDanger" weight="fill" />
          <Text variant="label" tone="onDanger" className="shrink">
            {message}
          </Text>
        </View>
      </Animated.View>
    </View>
  )
}
