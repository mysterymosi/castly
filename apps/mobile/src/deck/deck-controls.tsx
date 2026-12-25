import { fontFamily } from "@workspace/ui-tokens"
import { useEffect, type ReactNode } from "react"
import { Pressable, Text as RNText, View } from "react-native"
import Animated, {
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated"

import { Icon } from "@/components/ui/icon"
import { useTokens } from "@/hooks/use-tokens"

/**
 * The deck's header controls: undo and filters sharing one container, the progress line under
 * them, and, while the deck casts for a role, the role it casts for.
 */

/** Each half of the container, border included. Drawn tight around its icon. */
const CELL = 40

/**
 * Filters, with the number applied on a Safelight badge. Once there's a swipe to take back, the
 * container stretches to the left and undo appears in the space.
 */
export function DeckTools({
  canUndo,
  undosLeft,
  filterCount,
  disabled,
  onUndo,
  onFilters,
}: {
  /** Whether undo shows at all. */
  canUndo: boolean
  /** Null when the session has no undo limit. */
  undosLeft: number | null
  filterCount: number
  /** While a decision is in flight: both stay in place, dimmed. */
  disabled: boolean
  onUndo: () => void
  onFilters: () => void
}) {
  const { color } = useTokens()
  const reduceMotion = useReducedMotion()
  const reveal = useSharedValue(canUndo ? 1 : 0)
  useEffect(() => {
    const target = canUndo ? 1 : 0
    reveal.set(
      reduceMotion
        ? withTiming(target, { duration: 150, reduceMotion: ReduceMotion.Never })
        : withSpring(target, { duration: 420, dampingRatio: 0.82 })
    )
  }, [canUndo, reduceMotion, reveal])

  // Width, not scale, so the corners stay true. The container is absolute and so are its two
  // buttons, both held to the right edge, so nothing else is laid out again as it stretches.
  // Every style is in the animated one: NativeWind drops plain ones passed beside it.
  const containerStyle = useAnimatedStyle(() => ({
    position: "absolute",
    top: 0,
    right: 0,
    height: CELL,
    width: CELL + (reduceMotion ? Math.round(reveal.get()) : reveal.get()) * CELL,
    overflow: "hidden",
    borderWidth: 1,
    borderRadius: CELL / 2,
    borderColor: color.border,
    backgroundColor: color.surface,
  }))
  const undoStyle = useAnimatedStyle(() => ({
    position: "absolute",
    top: -1,
    right: CELL - 1,
    width: CELL,
    height: CELL,
    opacity: interpolate(reveal.get(), [0.35, 1], [0, 1], "clamp"),
    transform: reduceMotion ? [] : [{ scale: interpolate(reveal.get(), [0, 1], [0.6, 1], "clamp") }],
  }))

  return (
    <View style={{ width: CELL * 2, height: CELL }} pointerEvents="box-none">
      <Animated.View style={containerStyle}>
        <Animated.View
          style={undoStyle}
          pointerEvents={canUndo ? "auto" : "none"}
          accessibilityElementsHidden={!canUndo}
          importantForAccessibility={canUndo ? "auto" : "no-hide-descendants"}
          aria-hidden={!canUndo}
        >
          <ToolButton
            label={undosLeft === null ? "Undo last swipe" : `Undo last swipe, ${undosLeft} left this session`}
            disabled={disabled || !canUndo}
            dimmed={disabled}
            onPress={onUndo}
          >
            <Icon name="undo" size={22} />
          </ToolButton>
        </Animated.View>
        <View style={{ position: "absolute", top: -1, right: -1, width: CELL, height: CELL }}>
          <ToolButton
            label={filterCount > 0 ? `Filters, ${filterCount} applied` : "Filters"}
            disabled={disabled}
            dimmed={disabled}
            onPress={onFilters}
          >
            <Icon name="filters" size={22} />
            {filterCount > 0 ? (
              <View
                className="bg-accent absolute items-center justify-center rounded-pill"
                style={{ top: 3, right: 3, width: 15, height: 15 }}
                importantForAccessibility="no-hide-descendants"
              >
                <RNText
                  maxFontSizeMultiplier={1}
                  style={{ color: color.onAccent, fontFamily: fontFamily.bodyBold, fontSize: 9.5, lineHeight: 11 }}
                >
                  {filterCount > 9 ? "9+" : filterCount}
                </RNText>
              </View>
            ) : null}
          </ToolButton>
        </View>
      </Animated.View>
    </View>
  )
}

function ToolButton({
  label,
  disabled,
  dimmed,
  onPress,
  children,
}: {
  label: string
  disabled: boolean
  dimmed: boolean
  onPress: () => void
  children: ReactNode
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className="flex-1 items-center justify-center active:opacity-60"
      style={{ opacity: dimmed ? 0.35 : 1 }}
    >
      {children}
    </Pressable>
  )
}

/**
 * How far through the session the booker is: shortlisted against the goal when there is one,
 * otherwise cards seen against the queue. A line only, no labels; screen readers get the numbers.
 */
export function DeckProgress({ value, max, label }: { value: number; max: number; label: string }) {
  const fraction = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max, now: Math.min(value, max) }}
      className="bg-surfaceMuted overflow-hidden rounded-pill"
      style={{ height: 3 }}
    >
      <View className="bg-accent rounded-pill" style={{ height: 3, width: `${fraction * 100}%` }} />
    </View>
  )
}

/**
 * The role the deck casts for, as an applied filter: Interested lands on its shortlist. The cross
 * goes back to all talent.
 */
export function RoleChip({ title, onClear }: { title: string; onClear: () => void }) {
  return (
    <View className="flex-row" style={{ minWidth: 0 }}>
      <View
        className="bg-surface border-border flex-row items-center rounded-pill border"
        style={{ minWidth: 0, flexShrink: 1, height: 32, paddingLeft: 12, gap: 6 }}
      >
        <Icon name="film" size={14} tone="textMuted" />
        <RNText
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          style={{ flexShrink: 1, fontFamily: fontFamily.bodyMedium, fontSize: 13, lineHeight: 16 }}
          className="text-text"
        >
          Casting {title}
        </RNText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Stop casting ${title}, show all talent`}
          onPress={onClear}
          hitSlop={8}
          className="items-center justify-center active:opacity-60"
          style={{ width: 32, height: 32 }}
        >
          <Icon name="close" size={13} tone="textMuted" />
        </Pressable>
      </View>
    </View>
  )
}
