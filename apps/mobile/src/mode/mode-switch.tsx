import { router } from "expo-router"
import { useState } from "react"
import { ActivityIndicator, View } from "react-native"

import { authApi } from "@/auth/client"
import { errorMessage, useSession } from "@/auth/session-provider"
import { type IconName } from "@/components/ui/icon"
import { ListRow } from "@/components/ui/list"
import { InlineError } from "@/components/ui/states"
import { useTokens } from "@/hooks/use-tokens"
import { haptics } from "@/lib/haptics"
import { enterMode, useActiveMode, type ActiveMode } from "@/mode/active-mode"
import { queryClient, trpcQuery } from "@/trpc/query-client"

export const modeInfo: Record<
  ActiveMode,
  { title: string; body: string; icon: IconName }
> = {
  talent: { title: "Talent", body: "Your studio and portfolio", icon: "star" },
  booker: {
    title: "Booker",
    body: "Discover and shortlist talent",
    icon: "briefcase",
  },
}

/**
 * The two sides of Castly as a choice list: tap one to switch to it, or to turn it on first if
 * the account doesn't have it. Lives in sheets (the mode sheet, Settings): `onLeave` closes the
 * sheet before the tab bar changes underneath it.
 */
export function ModeSwitch({ onLeave }: { onLeave: () => void }) {
  const { me, refreshMe } = useSession()
  const activeMode = useActiveMode()
  const [pending, setPending] = useState<ActiveMode | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { color } = useTokens()

  if (!me) return null

  async function switchTo(mode: ActiveMode) {
    if (!me || pending) return
    if (me.modes.includes(mode)) {
      if (mode === activeMode) return
      onLeave()
      enterMode(mode)
      return
    }
    setPending(mode)
    setError(null)
    try {
      await authApi.enableMode(mode)
      await refreshMe()
      await queryClient.invalidateQueries(
        mode === "booker"
          ? trpcQuery.booker.pathFilter()
          : trpcQuery.talent.pathFilter()
      )
      haptics.success()
      onLeave()
      // Booker mode is only useful once we know what kind of work they do (PRD §6.2).
      enterMode(
        mode,
        mode === "booker" ? () => router.push("/booker-setup") : undefined
      )
    } catch (caught) {
      haptics.error()
      setError(errorMessage(caught, "Could not turn on that mode"))
    } finally {
      setPending(null)
    }
  }

  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Mode">
      {(Object.keys(modeInfo) as ActiveMode[]).map((mode) => {
        const enabled = me.modes.includes(mode)
        const info = modeInfo[mode]
        return (
          <ListRow
            key={mode}
            icon={info.icon}
            title={info.title}
            subtitle={
              enabled
                ? info.body
                : `Not turned on. Tap to turn on ${info.title.toLowerCase()} mode`
            }
            accessory="check"
            selected={mode === activeMode && enabled}
            trailing={
              pending === mode ? (
                <ActivityIndicator color={color.text} />
              ) : undefined
            }
            disabled={pending !== null}
            onPress={() => void switchTo(mode)}
          />
        )
      })}
      {error ? <InlineError message={error} className="mx-5 mt-2" /> : null}
    </View>
  )
}
