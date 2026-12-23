import { useEffect, useState, type ReactNode } from "react"
import { StyleSheet, useWindowDimensions, View, type DimensionValue, type StyleProp, type ViewStyle } from "react-native"
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { scheduleOnRN } from "react-native-worklets"

import { Card } from "@/components/ui/card"
import { cn } from "@/lib/cn"

const PULSE_MS = 700
const PULSE_LOW = 0.55
const FADE_IN_MS = 220
const FADE_OUT_MS = 160
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1)
/** Liquid Glass under a parent at exactly 0 opacity never draws (expo-glass-effect, known issue). */
const NEARLY_HIDDEN = 0.02

/** One pulsing placeholder block; size and corners come from `className` or `style`. Still under reduced motion. */
export function Skeleton({ className, style }: { className?: string; style?: StyleProp<ViewStyle> }) {
  const reduceMotion = useReducedMotion()
  const opacity = useSharedValue(reduceMotion ? 1 : PULSE_LOW)

  useEffect(() => {
    if (reduceMotion) return
    opacity.set(withRepeat(withTiming(1, { duration: PULSE_MS }), -1, true))
    return () => cancelAnimation(opacity)
  }, [opacity, reduceMotion])

  // Everything sits in the animated style: NativeWind drops classes and plain styles beside one.
  const pulse = useAnimatedStyle(() => ({
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: opacity.get(),
  }))
  return (
    <View className={cn("overflow-hidden", className ?? "rounded-lg")} style={StyleSheet.flatten(style)}>
      <Animated.View style={pulse}>
        <View className="flex-1 bg-text/10" />
      </Animated.View>
    </View>
  )
}

/**
 * A line of text to come: takes the full `lineHeight` (grown with the user's text size, as `Text`
 * grows) and draws a shorter bar in it, so the real line lands without moving its neighbours.
 */
export function SkeletonLine({
  width = "100%",
  lineHeight = 24,
  className,
}: {
  width?: DimensionValue
  lineHeight?: number
  className?: string
}) {
  const { fontScale } = useWindowDimensions()
  const height = lineHeight * Math.min(fontScale, 2)
  return (
    <View className={cn("justify-center", className)} style={{ height }}>
      <Skeleton className="rounded-pill" style={{ width, height: Math.round(height * 0.55) }} />
    </View>
  )
}

/** Announces a set of placeholders as one busy element, so a screen reader hears the label, not blocks. */
export function SkeletonGroup({
  label,
  className,
  style,
  children,
}: {
  label: string
  className?: string
  style?: StyleProp<ViewStyle>
  children: ReactNode
}) {
  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      accessibilityLiveRegion="polite"
      className={className}
      style={StyleSheet.flatten(style)}
    >
      {children}
    </View>
  )
}

/** Fades its children up from the moment they mount, when `animate` is set at that moment. */
function FadeUp({ animate, fill, children }: { animate: boolean; fill: boolean; children: ReactNode }) {
  const opacity = useSharedValue(animate ? NEARLY_HIDDEN : 1)
  useEffect(() => {
    opacity.set(withTiming(1, { duration: FADE_IN_MS, easing: EASE_OUT }))
  }, [opacity])
  // `flex` is in here for the same reason as in `Skeleton`.
  const fade = useAnimatedStyle(() => ({ opacity: opacity.get(), ...(fill ? { flex: 1 } : null) }))
  return <Animated.View style={fade}>{children}</Animated.View>
}

/**
 * Holds the skeleton. When `leaving`, it lifts out of the layout (so the content takes its place at
 * once) and fades over the content, then calls `onGone`. A layout `exiting` animation doesn't play here.
 */
function FadeAway({
  leaving,
  fill,
  onGone,
  children,
}: {
  leaving: boolean
  fill: boolean
  onGone: () => void
  children: ReactNode
}) {
  const opacity = useSharedValue(1)
  useEffect(() => {
    if (!leaving) {
      opacity.set(1)
      return
    }
    opacity.set(
      withTiming(0, { duration: FADE_OUT_MS, easing: EASE_OUT }, (finished) => {
        if (finished) scheduleOnRN(onGone)
      })
    )
  }, [leaving, onGone, opacity])
  const fade = useAnimatedStyle(() => ({ opacity: opacity.get(), ...(fill ? { flex: 1 } : null) }))
  return (
    <View
      pointerEvents={leaving ? "none" : "auto"}
      accessibilityElementsHidden={leaving}
      importantForAccessibility={leaving ? "no-hide-descendants" : "auto"}
      style={leaving ? [styles.over, fill && styles.overFill] : fill && styles.fill}
    >
      <Animated.View style={fade}>{children}</Animated.View>
    </View>
  )
}

/**
 * Shows `skeleton` while `loading`, then cross-fades it into the children in place. Content that is
 * ready on the first render (cached data) shows at once, without a fade.
 *
 * Keep it mounted across the change. In a component with an early return for loading, return a
 * `SkeletonHandoff` from both branches at the same place in the tree. Children are evaluated even
 * while loading, so guard them: `{data ? <List data={data} /> : null}`.
 */
export function SkeletonHandoff({
  loading,
  skeleton,
  label,
  fill = false,
  className,
  children,
}: {
  loading: boolean
  skeleton?: ReactNode
  /** Read out while loading. Leave it off when `skeleton` holds controls or its own `SkeletonGroup`. */
  label?: string
  /** Take the parent's remaining height (screens and lists). Leave it off inside a ScrollView. */
  fill?: boolean
  className?: string
  children?: ReactNode
}) {
  const reduceMotion = useReducedMotion()
  // The skeleton outlives `loading` by its fade. `skeleton` is only passed while loading in an
  // early-return screen, so the last one is kept to fade out.
  const [shown, setShown] = useState<{ skeleton: ReactNode; label?: string } | null>(loading ? { skeleton, label } : null)
  if (loading && !shown) setShown({ skeleton, label })
  const [gone] = useState(() => () => setShown(null))
  const visible = loading ? { skeleton, label } : shown

  return (
    <View className={className} style={fill ? styles.fill : undefined}>
      {loading ? null : (
        <FadeUp key="content" animate={!!shown && !reduceMotion} fill={fill}>
          {children}
        </FadeUp>
      )}
      {visible ? (
        <FadeAway key="skeleton" leaving={!loading} fill={fill} onGone={gone}>
          {visible.label ? (
            <SkeletonGroup label={visible.label} style={fill ? styles.fill : undefined}>
              {visible.skeleton}
            </SkeletonGroup>
          ) : (
            visible.skeleton
          )}
        </FadeAway>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  over: { position: "absolute", top: 0, left: 0, right: 0 },
  overFill: { bottom: 0 },
})

const times = (count: number) => Array.from({ length: count }, (_, i) => i)
/** Uneven widths, so a stack of rows reads as text rather than a grid. */
const NAME_WIDTHS = ["52%", "40%", "60%", "46%"] as const
const PREVIEW_WIDTHS = ["82%", "68%", "74%", "90%"] as const

/** Rows shaped like the inbox's matches and chats: avatar, name and time, role, last message. */
export function ListRowSkeleton({
  count = 6,
  avatarSize = 52,
  separator = true,
}: {
  count?: number
  avatarSize?: number
  /** The hairline between rows, inset past the avatar. */
  separator?: boolean
}) {
  return (
    <View>
      {times(count).map((i) => (
        <View key={i}>
          {separator && i > 0 ? <View className="ml-16 h-px bg-border" /> : null}
          <View className="flex-row items-center gap-3 py-3">
            <Skeleton className="rounded-pill" style={{ width: avatarSize, height: avatarSize }} />
            <View className="flex-1 gap-0.5">
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-1">
                  <SkeletonLine lineHeight={24} width={NAME_WIDTHS[i % NAME_WIDTHS.length]} />
                </View>
                <SkeletonLine lineHeight={18} width={36} />
              </View>
              <SkeletonLine lineHeight={18} width="44%" />
              <SkeletonLine lineHeight={22} width={PREVIEW_WIDTHS[i % PREVIEW_WIDTHS.length]} />
            </View>
          </View>
        </View>
      ))}
    </View>
  )
}

/** Cards shaped like an incoming interest: avatar and two lines, a row of tags, two buttons. */
export function CardSkeleton({ count = 3, className }: { count?: number; className?: string }) {
  return (
    <View className={cn("gap-3", className)}>
      {times(count).map((i) => (
        <Card key={i} className="gap-4">
          <View className="flex-row items-start gap-3">
            <Skeleton className="h-11 w-11 rounded-pill" />
            <View className="flex-1 gap-1">
              <SkeletonLine lineHeight={24} width={PREVIEW_WIDTHS[i % PREVIEW_WIDTHS.length]} />
              <SkeletonLine lineHeight={18} width={NAME_WIDTHS[i % NAME_WIDTHS.length]} />
            </View>
          </View>
          <View className="flex-row gap-2">
            <Skeleton className="h-8 w-28 rounded-pill" />
            <Skeleton className="h-8 w-24 rounded-pill" />
          </View>
          <View className="flex-row gap-2">
            <Skeleton className="h-11 w-28 rounded-pill" />
            <Skeleton className="h-11 flex-1 rounded-pill" />
          </View>
        </Card>
      ))}
    </View>
  )
}

/** Same-sized bars, for a list of rows or choices whose inside isn't worth drawing. */
export function BarSkeleton({
  count = 4,
  height = 56,
  className,
}: {
  count?: number
  height?: number
  className?: string
}) {
  return (
    <View className={cn("gap-2", className)}>
      {times(count).map((i) => (
        <Skeleton key={i} className="w-full rounded-lg" style={{ height }} />
      ))}
    </View>
  )
}

/**
 * The loading state for content without a shape of its own: a heading, a line and some blocks.
 * `screen` is for a route that returns it alone: page background, status bar inset and gutters.
 */
export function LoadingState({
  label = "Loading",
  screen = false,
  className,
}: {
  label?: string
  screen?: boolean
  className?: string
}) {
  const insets = useSafeAreaInsets()
  return (
    <SkeletonGroup
      label={label}
      className={cn("gap-4", screen && "flex-1 bg-bg px-5", className)}
      style={{ paddingTop: screen ? insets.top + 16 : 16 }}
    >
      <View className="gap-1">
        <SkeletonLine lineHeight={34} width="55%" />
        <SkeletonLine lineHeight={22} width="80%" />
      </View>
      <BarSkeleton count={4} className="gap-3" />
    </SkeletonGroup>
  )
}
