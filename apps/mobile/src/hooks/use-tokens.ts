import { colors, type ColorScheme } from "@workspace/ui-tokens"
import { createContext, useContext } from "react"
import { useColorScheme } from "react-native"

/** A subtree pinned to one scheme (`theme/dark-scope.tsx`); null follows the app. */
export const SchemeOverride = createContext<ColorScheme | null>(null)

/** The scheme in effect: a `DarkScope` above, else the choice in Settings, else the phone's. */
export function useScheme(): ColorScheme {
  const override = useContext(SchemeOverride)
  const system = useColorScheme()
  return override ?? (system === "dark" ? "dark" : "light")
}

/** Raw token values for APIs that can't take a className (native tabs, SVG fills, ActivityIndicator). */
export function useTokens() {
  const scheme = useScheme()
  return { scheme, color: colors[scheme] }
}
