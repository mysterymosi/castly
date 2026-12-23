import { router } from "expo-router"

import { IconButton } from "@/components/ui/icon-button"

/** The profile tab's top-corner control: opens the Settings sheet. */
export function SettingsButton() {
  return (
    <IconButton
      icon="gear"
      variant="surface"
      accessibilityLabel="Settings"
      onPress={() => router.push("/settings")}
    />
  )
}
