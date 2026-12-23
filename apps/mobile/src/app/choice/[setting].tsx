import { router, useLocalSearchParams } from "expo-router"
import { View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { ListRow, ListSection } from "@/components/ui/list"
import { Text } from "@/components/ui/text"
import { setDeckGoal, useDeckGoal } from "@/deck/deck-goal"
import { haptics } from "@/lib/haptics"
import { appearanceChoices, goalChoices } from "@/settings/choices"
import { setAppearance, useAppearancePreference } from "@/theme/appearance"

/**
 * A setting's choices, one checked, in a sheet over Settings: tap one to choose it and close.
 * `setting` is `appearance` or `deck-goal`.
 */
export default function ChoiceSheet() {
  const { setting } = useLocalSearchParams<{ setting: string }>()
  const insets = useSafeAreaInsets()
  const appearance = useAppearancePreference()
  const goal = useDeckGoal()

  function choose(apply: () => void) {
    haptics.selection()
    apply()
    router.back()
  }

  let title: string
  let body: string | undefined
  let rows
  if (setting === "deck-goal") {
    title = "Shortlist goal"
    body =
      "How many talents to shortlist each session. Discover shows how close you are."
    rows = goalChoices.map((option) => (
      <ListRow
        key={String(option.value)}
        title={option.label}
        accessory="check"
        selected={option.value === goal}
        onPress={() => choose(() => setDeckGoal(option.value))}
      />
    ))
  } else {
    title = "Appearance"
    rows = appearanceChoices.map((option) => (
      <ListRow
        key={option.value}
        title={option.label}
        subtitle={option.subtitle}
        accessory="check"
        selected={option.value === appearance}
        onPress={() => choose(() => setAppearance(option.value))}
      />
    ))
  }

  return (
    <View
      className="bg-bg pt-6"
      style={{ paddingBottom: Math.max(insets.bottom, 16) }}
    >
      <View className="gap-1 px-5 pb-2">
        <Text variant="title" accessibilityRole="header">
          {title}
        </Text>
        {body ? (
          <Text variant="body-sm" tone="muted">
            {body}
          </Text>
        ) : null}
      </View>
      <ListSection first>
        <View accessibilityRole="radiogroup" accessibilityLabel={title}>
          {rows}
        </View>
      </ListSection>
    </View>
  )
}
