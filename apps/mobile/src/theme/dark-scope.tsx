import { colors, hexToRgbChannels } from "@workspace/ui-tokens"
import { vars } from "nativewind"
import { View, type ViewProps } from "react-native"

import { SchemeOverride } from "@/hooks/use-tokens"

/** The dark palette as CSS variables, for a subtree whatever the app's scheme. */
const darkPalette = vars(
  Object.fromEntries(
    Object.entries(colors.dark).map(([role, hex]) => [`--color-${role}`, hexToRgbChannels(hex)])
  )
)

/**
 * Pins its children to the dark palette whatever the app's scheme: className tokens through CSS
 * variables, and JS tokens (`useTokens`, Icon `tone`) through `SchemeOverride`. Used for text over
 * a photo's scrim and for the deck, which is always projected on dark.
 */
export function DarkScope({ style, ...rest }: ViewProps) {
  return (
    <SchemeOverride.Provider value="dark">
      <View style={[darkPalette, style]} {...rest} />
    </SchemeOverride.Provider>
  )
}
