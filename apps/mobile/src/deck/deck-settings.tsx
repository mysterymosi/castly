import { View } from "react-native"

import { Chip } from "@/components/ui/chip"
import { Text } from "@/components/ui/text"
import { DataSaverSetting } from "@/deck/data-saver-controls"
import { DECK_GOAL_CHOICES, setDeckGoal, useDeckGoal } from "@/deck/deck-goal"
import { haptics } from "@/lib/haptics"

/**
 * The deck's settings, in Account (booker mode): the shortlist goal every session starts with,
 * shown on Discover as the progress line under the header, and data saver.
 */
export function DeckSettings() {
  const goal = useDeckGoal()
  const choose = (next: number | null) => {
    if (next === goal) return
    haptics.selection()
    setDeckGoal(next)
  }
  return (
    <View className="gap-3">
      <Text variant="caption" tone="muted">
        Deck
      </Text>
      <View className="gap-3">
        <View className="gap-0.5">
          <Text variant="body-strong">Shortlist goal</Text>
          <Text variant="footnote" tone="muted">
            How many talents to shortlist each session. Discover shows how close you are.
          </Text>
        </View>
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          <Chip label="No goal" selected={goal === null} onPress={() => choose(null)} />
          {DECK_GOAL_CHOICES.map((n) => (
            <Chip key={n} label={String(n)} selected={goal === n} onPress={() => choose(n)} />
          ))}
        </View>
      </View>
      <DataSaverSetting />
    </View>
  )
}
