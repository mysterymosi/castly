import { motion } from "@workspace/ui-tokens"
import { useEffect, useRef, useState } from "react"
import { Platform, Pressable, View } from "react-native"
import Animated, {
  Easing,
  interpolateColor,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated"

import { useTokens } from "@/hooks/use-tokens"
import { haptics } from "@/lib/haptics"

const TRACK_WIDTH = 51
const TRACK_HEIGHT = 31
const KNOB = 27
const BORDER = 1
/** From the inside of the track's border to the knob. */
const INSET = 1
const INNER_WIDTH = TRACK_WIDTH - 2 * (BORDER + INSET)

/** Extra knob width while a finger is down, and at the middle of a slide. */
const PRESS_STRETCH = 5
const SLIDE_STRETCH = 10
/** Height lost per point of width gained, so the knob squashes rather than grows. */
const SQUASH = 0.3

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1)
const SLIDE = { duration: 280, dampingRatio: 0.9 }
const LAND = { duration: 300, dampingRatio: 0.5 }

/** Grows the visible 31pt track to a 44pt touch target without making rows taller. */
const HIT_SLOP = { top: 7, bottom: 7, left: 4, right: 4 }

type SwitchTone = "positive" | "inverse"

/**
 * The drawing alone: no touch, haptic or accessibility. For a row that is itself the switch; use
 * `Switch` everywhere else. The knob stretches as it slides, then lands round.
 */
export function SwitchTrack({
  value,
  pressed = false,
  disabled = false,
  tone = "positive",
}: {
  value: boolean
  pressed?: boolean
  disabled?: boolean
  /** `inverse` is the neutral pill of the filter panel. */
  tone?: SwitchTone
}) {
  const { color } = useTokens()
  const reduceMotion = useReducedMotion()
  const position = useSharedValue(value ? 1 : 0)
  const slideStretch = useSharedValue(0)
  const pressStretch = useSharedValue(0)
  const shown = useRef(value)

  useEffect(() => {
    if (shown.current === value) return
    shown.current = value
    const target = value ? 1 : 0
    if (reduceMotion) {
      // `Never`: the default would skip even this short slide.
      position.set(withTiming(target, { duration: 150, easing: EASE_OUT, reduceMotion: ReduceMotion.Never }))
      return
    }
    position.set(withSpring(target, SLIDE))
    slideStretch.set(
      withSequence(withTiming(SLIDE_STRETCH, { duration: 110, easing: EASE_OUT }), withSpring(0, LAND))
    )
  }, [value, reduceMotion, position, slideStretch])

  useEffect(() => {
    const target = pressed && !disabled && !reduceMotion ? PRESS_STRETCH : 0
    pressStretch.set(withTiming(target, { duration: motion.fast, easing: EASE_OUT }))
  }, [pressed, disabled, reduceMotion, pressStretch])

  const offTrack = color.surfaceMuted
  const offBorder = color.borderStrong
  const offKnob = color.textMuted
  const onTrack = tone === "inverse" ? color.inverse : color.positive
  const onKnob = tone === "inverse" ? color.onInverse : color.onPositive

  // Every style lives in the animated style: NativeWind's cssInterop on Animated.View drops plain
  // style entries passed alongside one.
  const trackStyle = useAnimatedStyle(() => ({
    width: TRACK_WIDTH,
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    borderWidth: BORDER,
    backgroundColor: interpolateColor(position.get(), [0, 1], [offTrack, onTrack]),
    borderColor: interpolateColor(position.get(), [0, 1], [offBorder, onTrack]),
  }))

  // Width, not scaleX, keeps the ends round. The knob is absolute and childless, so nothing else
  // is laid out again.
  const knobStyle = useAnimatedStyle(() => {
    const stretch = slideStretch.get() + pressStretch.get()
    const width = KNOB + stretch
    const height = Math.min(KNOB, KNOB - stretch * SQUASH)
    // Anchored to the side it rests on: a wider knob has less far to go.
    const x = Math.min(Math.max(position.get(), 0), 1) * (INNER_WIDTH - width)
    return {
      position: "absolute",
      top: INSET,
      left: INSET,
      borderRadius: KNOB / 2,
      width,
      height,
      backgroundColor: interpolateColor(position.get(), [0, 1], [offKnob, onKnob]),
      transform: [{ translateX: x }, { translateY: (KNOB - height) / 2 }],
    }
  })

  return (
    <View style={{ opacity: disabled ? 0.5 : 1 }}>
      <Animated.View style={trackStyle}>
        <Animated.View style={knobStyle} />
      </Animated.View>
    </View>
  )
}

export type SwitchProps = {
  value: boolean
  /** Called with the next value, after the haptic. The knob moves once `value` changes. */
  onValueChange: (next: boolean) => void
  disabled?: boolean
  accessibilityLabel: string
  accessibilityHint?: string
  tone?: SwitchTone
  testID?: string
}

/** The app's on/off control, without a label. Controlled. */
export function Switch({
  value,
  onValueChange,
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
  tone,
  testID,
}: SwitchProps) {
  const { color } = useTokens()
  const [pressed, setPressed] = useState(false)
  const [focused, setFocused] = useState(false)

  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ checked: value, disabled }}
      // react-native-web ignores accessibilityState.
      aria-checked={value}
      disabled={disabled}
      hitSlop={HIT_SLOP}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      onPress={() => {
        haptics.selection()
        onValueChange(!value)
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[
        { borderRadius: TRACK_HEIGHT / 2 },
        // On web the ring is `:focus-visible` (focus-ring.css).
        focused && Platform.OS !== "web"
          ? { outlineColor: color.focus, outlineWidth: 2, outlineOffset: 2, outlineStyle: "solid" }
          : null,
      ]}
    >
      <SwitchTrack value={value} pressed={pressed} disabled={disabled} tone={tone} />
    </Pressable>
  )
}
