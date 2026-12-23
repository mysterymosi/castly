import { View } from "react-native"

import { Icon } from "@/components/ui/icon"
import { PressableCard } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { InlineError } from "@/components/ui/states"
import { Text } from "@/components/ui/text"

/** Settings-style row: icon tile, title and one-line description, switch on the right. Tap anywhere to toggle. */
export function AutoAcceptCard({
  value,
  onChange,
  error,
}: {
  value: boolean
  onChange: (enabled: boolean) => void
  error?: string | null
}) {
  const label = "Auto-accept verified bookers"
  return (
    <View className="gap-2">
      <PressableCard
        accessibilityRole="switch"
        accessibilityLabel={label}
        accessibilityState={{ checked: value }}
        haptic={false}
        className="flex-row items-center gap-3 px-4 py-3"
        onPress={() => onChange(!value)}
      >
        <View className="rounded-pill h-11 w-11 items-center justify-center bg-accent/20">
          <Icon name="verified" size={22} tone="accentText" />
        </View>
        <View className="flex-1 gap-0.5">
          <Text variant="body-strong">{label}</Text>
          <Text variant="footnote" tone="muted">
            Professionally verified bookers open a chat straight away.
          </Text>
        </View>
        <Switch
          value={value}
          onValueChange={onChange}
          accessibilityLabel={label}
          testID="auto-accept-switch"
        />
      </PressableCard>
      {error ? <InlineError message={error} /> : null}
    </View>
  )
}
