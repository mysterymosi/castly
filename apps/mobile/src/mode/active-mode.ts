import { router, type Href } from "expo-router"
import { useSyncExternalStore } from "react"

import { authApi } from "@/auth/client"
import { useSession } from "@/auth/session-provider"
import {
  readStoredMode,
  setActiveMode,
  subscribeStoredMode,
  type ActiveMode,
} from "@/mode/mode-store"

export { setActiveMode, type ActiveMode }

/**
 * Each mode's own tab, where the app opens and where a switch lands: the talent's studio, the
 * booker's deck. An account can hold both modes; the tab bar shows one at a time
 * (`components/app-tabs.tsx`).
 */
export const modeHome: Record<ActiveMode, Href> = {
  talent: "/studio",
  booker: "/discover",
}

/**
 * The mode on screen: the stored choice while the account still has it enabled, else the first
 * mode it has, else talent (whose studio offers to turn talent mode on).
 */
export function useActiveMode(): ActiveMode {
  const { me } = useSession()
  const choice = useSyncExternalStore(
    subscribeStoredMode,
    readStoredMode,
    readStoredMode
  )
  const enabled = me?.modes ?? []
  if (choice && enabled.includes(choice)) return choice
  if (enabled.includes("talent")) return "talent"
  if (enabled.includes("booker")) return "booker"
  return "talent"
}

/**
 * A user's switch: shows `mode`'s tabs, opens its home tab, and tells the account, so their next
 * device opens here too. The account is told in the background; if that fails, only a new device
 * opens on the old side. The jump waits a tick: until the tab bar has re-rendered, the home tab
 * is still hidden, and a hidden tab can't take focus.
 */
export function enterMode(mode: ActiveMode, then?: () => void) {
  setActiveMode(mode)
  void authApi.setActiveMode(mode).catch(() => {})
  setTimeout(() => {
    router.navigate(modeHome[mode])
    then?.()
  }, 0)
}
