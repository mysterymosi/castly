import { router, useLocalSearchParams } from "expo-router"
import { View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { ListSection } from "@/components/ui/list"
import { Text } from "@/components/ui/text"
import { ModeSwitch } from "@/mode/mode-switch"

/**
 * The mode sheet: talent or booker. Opened from a profile tab's title, or from Settings
 * (`from=settings`), in which case a switch closes Settings too: the tab bar is changing under it.
 */
export default function ModeSheet() {
  const { from } = useLocalSearchParams<{ from?: string }>()
  const insets = useSafeAreaInsets()
  return (
    <View
      className="bg-bg pt-6"
      style={{ paddingBottom: Math.max(insets.bottom, 16) }}
    >
      <View className="gap-1 px-5 pb-2">
        <Text variant="title" accessibilityRole="header">
          Switch mode
        </Text>
        <Text variant="body-sm" tone="muted">
          One account, two sides. Your inbox and settings come with you.
        </Text>
      </View>
      <ListSection first>
        <ModeSwitch
          onLeave={() => router.dismiss(from === "settings" ? 2 : 1)}
        />
      </ListSection>
    </View>
  )
}
