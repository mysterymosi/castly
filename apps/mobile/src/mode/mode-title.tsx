import { router } from "expo-router"
import { View } from "react-native"

import { GlassFill } from "@/components/ui/glass"
import { Icon } from "@/components/ui/icon"
import { PressableScale } from "@/components/ui/pressable-scale"
import { Text } from "@/components/ui/text"
import { useActiveMode } from "@/mode/active-mode"
import { modeInfo } from "@/mode/mode-switch"
import { displayLine } from "@/theme/display-line"

/**
 * The Liquid Glass pill showing the active side (Talent or Booker) with the swap icon. A tap opens
 * the mode sheet.
 */
export function ModeSwitcher() {
  const mode = useActiveMode()
  return (
    // PressableScale fills its parent's width; this View is what sizes the pill.
    <View>
      <PressableScale
        haptic="selection"
        accessibilityRole="button"
        accessibilityLabel={`${modeInfo[mode].title} mode`}
        accessibilityHint="Switches between talent and booker"
        onPress={() => router.push("/mode")}
        hitSlop={8}
        className="rounded-pill border-text/20 min-h-9 flex-row items-center gap-2 border px-3.5"
      >
        <GlassFill />
        <Text variant="label">{modeInfo[mode].title}</Text>
        <Icon name="swap" size={16} tone="text" />
      </PressableScale>
    </View>
  )
}

/**
 * A tab's title (Studio, or Profile). By default it sits under the mode switcher; pass
 * `withSwitcher={false}` when the screen places the switcher elsewhere in its header.
 */
export function ModeTitle({
  title,
  withSwitcher = true,
}: {
  title: string
  withSwitcher?: boolean
}) {
  return (
    <View className="shrink items-start gap-2">
      {withSwitcher ? <ModeSwitcher /> : null}
      <Text
        variant="display-sm"
        accessibilityRole="header"
        className="tracking-[-0.82px]"
        style={displayLine(33)}
        numberOfLines={1}
      >
        {title}
      </Text>
    </View>
  )
}
