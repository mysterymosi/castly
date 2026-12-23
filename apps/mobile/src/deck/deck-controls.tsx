import { fontFamily } from "@workspace/ui-tokens"
import type { ReactNode } from "react"
import { Pressable, Text as RNText, View } from "react-native"

import { Icon } from "@/components/ui/icon"
import { useTokens } from "@/hooks/use-tokens"

/**
 * The deck's header controls: undo and filters beside the logo, the progress line under them,
 * and, while the deck casts for a role, the role it casts for.
 */

/** A 44pt square header button on the surface, as the filters button was drawn. */
function HeaderButton({
  label,
  disabled,
  onPress,
  children,
}: {
  label: string
  disabled?: boolean
  onPress: () => void
  children: ReactNode
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      className="bg-surface border-border items-center justify-center rounded-lg border active:opacity-80"
      style={{ width: 44, height: 44, opacity: disabled ? 0.35 : 1 }}
    >
      {children}
    </Pressable>
  )
}

/** Takes back the last swipe. Dimmed while there's none to take back. */
export function UndoButton({
  undosLeft,
  disabled,
  onPress,
}: {
  /** Null when the session has no undo limit. */
  undosLeft: number | null
  disabled?: boolean
  onPress: () => void
}) {
  return (
    <HeaderButton
      label={undosLeft === null ? "Undo last swipe" : `Undo last swipe, ${undosLeft} left this session`}
      disabled={disabled}
      onPress={onPress}
    >
      <Icon name="undo" size={20} />
    </HeaderButton>
  )
}

/** Filters, with the number applied on a Safelight badge. */
export function FiltersButton({
  count,
  disabled,
  onPress,
}: {
  count: number
  disabled?: boolean
  onPress: () => void
}) {
  const { color } = useTokens()
  return (
    <HeaderButton
      label={count > 0 ? `Filters, ${count} applied` : "Filters"}
      disabled={disabled}
      onPress={onPress}
    >
      <Icon name="filters" size={20} />
      {count > 0 ? (
        <View
          className="bg-accent absolute items-center justify-center rounded-pill"
          style={{ top: 5, right: 5, width: 15, height: 15 }}
          importantForAccessibility="no-hide-descendants"
        >
          <RNText
            maxFontSizeMultiplier={1}
            style={{ color: color.onAccent, fontFamily: fontFamily.bodyBold, fontSize: 9.5, lineHeight: 11 }}
          >
            {count > 9 ? "9+" : count}
          </RNText>
        </View>
      ) : null}
    </HeaderButton>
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
