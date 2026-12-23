import { router } from "expo-router"
import { useState } from "react"
import { ActivityIndicator, ScrollView, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { useSession } from "@/auth/session-provider"
import { IconButton } from "@/components/ui/icon-button"
import { ListRow, ListSection } from "@/components/ui/list"
import { Text } from "@/components/ui/text"
import { DeckSettings } from "@/deck/deck-settings"
import { useTokens } from "@/hooks/use-tokens"
import { useActiveMode } from "@/mode/active-mode"
import { modeInfo } from "@/mode/mode-switch"
import { NotificationSettings } from "@/notification/notification-settings"
import { appearanceLabel } from "@/settings/choices"
import { useAppearancePreference } from "@/theme/appearance"

/**
 * Settings, a sheet over either profile tab, as a grouped list: the account, the mode (the second
 * way to switch, after the title), the deck in booker mode, appearance, notifications, sign out.
 * Rows with a choice open it in a sheet of its own.
 */
export default function SettingsSheet() {
  const { me, signOut } = useSession()
  const mode = useActiveMode()
  const appearance = useAppearancePreference()
  const insets = useSafeAreaInsets()
  const { color } = useTokens()
  const [signingOut, setSigningOut] = useState(false)

  if (!me) return null
  const booker = mode === "booker" && me.modes.includes("booker")

  async function handleSignOut() {
    setSigningOut(true)
    // Signing out swaps the whole stack to Welcome; this sheet goes with it.
    await signOut()
  }

  return (
    // The scroll view is the sheet's first child, header included: a form sheet lays out and
    // tracks its first scroll view itself, and draws anything beside it underneath.
    <ScrollView
      className="bg-bg flex-1"
      contentContainerClassName="pt-6"
      contentContainerStyle={{
        paddingBottom: Math.max(insets.bottom, 20) + 12,
      }}
    >
      <View className="flex-row items-center justify-between px-5 pb-3">
        <Text variant="title" accessibilityRole="header">
          Settings
        </Text>
        <IconButton
          icon="close"
          variant="muted"
          size={36}
          accessibilityLabel="Close settings"
          onPress={() => router.back()}
        />
      </View>

      <ListSection title="Your account" first>
        <ListRow
          icon="person"
          title={me.email ?? me.phone ?? "Your account"}
          subtitle={`Signed in with ${me.email ? "email" : "phone"}`}
        />
      </ListSection>

      <ListSection title="How you use Castly">
        <ListRow
          icon={modeInfo[mode].icon}
          title="Mode"
          value={modeInfo[mode].title}
          onPress={() =>
            router.push({ pathname: "/mode", params: { from: "settings" } })
          }
        />
      </ListSection>

      {booker ? <DeckSettings /> : null}

      <ListSection title="Display">
        <ListRow
          icon="eye"
          title="Appearance"
          value={appearanceLabel(appearance)}
          onPress={() => router.push("/choice/appearance")}
        />
      </ListSection>

      <NotificationSettings userId={me.id} disabled={signingOut} />

      <ListSection>
        <ListRow
          icon="logout"
          title="Sign out"
          tone="danger"
          accessory="none"
          disabled={signingOut}
          trailing={
            signingOut ? <ActivityIndicator color={color.text} /> : undefined
          }
          onPress={handleSignOut}
        />
      </ListSection>
    </ScrollView>
  )
}
