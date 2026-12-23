import { router } from "expo-router"

import { ListRow, ListSection } from "@/components/ui/list"
import { Switch } from "@/components/ui/switch"
import { useDeckGoal } from "@/deck/deck-goal"
import { setDataSaver, useDataSaver } from "@/media/data-saver"
import { goalLabel } from "@/settings/choices"

/**
 * The deck's settings, a section of the Settings sheet in booker mode: the shortlist goal every
 * session starts with (shown on Discover as the progress line under the header), and data saver
 * (TECH_SPEC §10.3).
 */
export function DeckSettings() {
  const goal = useDeckGoal()
  const dataSaver = useDataSaver()
  return (
    <ListSection title="Deck">
      <ListRow
        icon="bookmark"
        title="Shortlist goal"
        value={goalLabel(goal)}
        onPress={() => router.push("/choice/deck-goal")}
      />
      <ListRow
        icon="data-saver"
        title="Data saver"
        subtitle="Showreels load at low quality, only when you tap play"
        trailing={
          <Switch
            testID="data-saver-switch"
            accessibilityLabel="Data saver"
            value={dataSaver}
            onValueChange={setDataSaver}
          />
        }
      />
    </ListSection>
  )
}
