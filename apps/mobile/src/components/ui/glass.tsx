import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect"
import { useEffect, useState, type ReactNode } from "react"
import { AccessibilityInfo, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native"

import { useScheme } from "@/hooks/use-tokens"

/** Glass where the system draws it: iOS 26 Liquid Glass, unless the user reduces transparency. */
function systemGlass() {
  if (Platform.OS !== "ios") return false
  try {
    // Some iOS 26 betas lack the API and crash on GlassView (expo/expo#40911).
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable()
  } catch {
    return false
  }
}

const SYSTEM_GLASS = systemGlass()

export function useGlass() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    if (!SYSTEM_GLASS) return
    void AccessibilityInfo.isReduceTransparencyEnabled().then(setReduced)
    const sub = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setReduced)
    return () => sub.remove()
  }, [])
  return SYSTEM_GLASS && !reduced
}

/** Without system glass: a frosted tint, light on dark and dark on light, with a hairline edge. */
const fallbacks: Record<"light" | "dark", ViewStyle> = {
  dark: { backgroundColor: "rgba(255, 255, 255, 0.16)" },
  light: { backgroundColor: "rgba(255, 255, 255, 0.55)" },
}

/** The body tint that makes glass read on a flat page, where there is nothing behind it to refract. */
const tints = { dark: "rgba(255, 255, 255, 0.08)", light: "rgba(255, 255, 255, 0.5)" } as const

/** A lit top edge and a soft lift: what makes a pane look like glass rather than a tint. */
const edge: Record<"light" | "dark", ViewStyle> = {
  light: { boxShadow: "inset 0 1px 0 rgba(255,255,255,0.9), 0 1px 3px rgba(13,13,15,0.10)" },
  dark: { boxShadow: "inset 0 1px 0 rgba(255,255,255,0.22), 0 1px 3px rgba(0,0,0,0.4)" },
}

/**
 * A pane of regular Liquid Glass, in the scheme in effect (a `DarkScope` pins it dark, as over the
 * deck's photos). Elsewhere it falls back to a translucent tint. `enabled` lets cards behind the
 * top one skip the GPU cost.
 */
export function GlassPane({
  style,
  interactive = false,
  enabled = true,
  children,
  fallbackStyle,
}: {
  style?: StyleProp<ViewStyle>
  interactive?: boolean
  enabled?: boolean
  children?: ReactNode
  /** Replaces the default tint when glass isn't drawn (e.g. an outline instead). */
  fallbackStyle?: ViewStyle
}) {
  const glass = useGlass()
  const scheme = useScheme()
  if (glass && enabled) {
    return (
      <GlassView
        glassEffectStyle="regular"
        colorScheme={scheme}
        tintColor={tints[scheme]}
        isInteractive={interactive}
        style={style}
      >
        {children}
      </GlassView>
    )
  }
  return <View style={[fallbackStyle ?? fallbacks[scheme], style]}>{children}</View>
}

/**
 * Glass behind a control's content: fills its parent, takes no touches, and rounds to `radius`.
 * The parent supplies the hairline border that keeps the pane readable on a flat page.
 */
export function GlassFill({ radius = 999, enabled = true }: { radius?: number; enabled?: boolean }) {
  const scheme = useScheme()
  return (
    <GlassPane
      enabled={enabled}
      style={[StyleSheet.absoluteFill, { borderRadius: radius }, edge[scheme]]}
    />
  )
}
