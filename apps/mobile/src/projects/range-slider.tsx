import { useEffect, useMemo, useState } from "react"
import { View, type AccessibilityActionEvent } from "react-native"
import { Gesture, GestureDetector } from "react-native-gesture-handler"
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated"
import { scheduleOnRN } from "react-native-worklets"

import { useTokens } from "@/hooks/use-tokens"
import { haptics } from "@/lib/haptics"

const THUMB = 28
const TRACK = 4

type Props = {
  /** Number of steps along the track; positions run 0…steps. */
  steps: number
  low: number
  high: number
  onChange: (low: number, high: number) => void
  /** What a position reads as, for VoiceOver. */
  describe: (position: number) => string
  label: string
  testID?: string
}

/**
 * Two thumbs on one track, in whole steps. Each thumb pans on its own and can't pass the other;
 * VoiceOver adjusts each one with swipe up and down.
 */
export function RangeSlider({ steps, low, high, onChange, describe, label, testID }: Props) {
  const { color } = useTokens()
  const [width, setWidth] = useState(0)
  const span = Math.max(1, width - THUMB)
  const lowPos = useSharedValue(low)
  const highPos = useSharedValue(high)
  const start = useSharedValue(0)

  // Parent-driven changes (an accessibility step, a reset) move the thumbs too.
  useEffect(() => lowPos.set(low), [low, lowPos])
  useEffect(() => highPos.set(high), [high, highPos])

  const pans = useMemo(() => {
    const perStep = span / steps
    const pan = (which: "low" | "high") =>
      Gesture.Pan()
        .hitSlop({ horizontal: 8, vertical: 10 })
        .onBegin(() => {
          start.set(which === "low" ? lowPos.get() : highPos.get())
        })
        .onUpdate((event) => {
          const raw = Math.round(start.get() + event.translationX / perStep)
          if (which === "low") {
            const next = Math.min(Math.max(0, raw), highPos.get())
            if (next === lowPos.get()) return
            lowPos.set(next)
            scheduleOnRN(onChange, next, highPos.get())
          } else {
            const next = Math.max(Math.min(steps, raw), lowPos.get())
            if (next === highPos.get()) return
            highPos.set(next)
            scheduleOnRN(onChange, lowPos.get(), next)
          }
          scheduleOnRN(haptics.selection)
        })
    return { low: pan("low"), high: pan("high") }
  }, [span, steps, onChange, lowPos, highPos, start])

  // Each animated view carries its animated style alone (position included): NativeWind's interop
  // drops plain styles that sit beside an animated one. Looks live on plain views inside.
  const fill = useAnimatedStyle(() => ({
    position: "absolute",
    top: (THUMB - TRACK) / 2,
    height: TRACK,
    left: THUMB / 2 + (lowPos.get() / steps) * span,
    width: ((highPos.get() - lowPos.get()) / steps) * span,
  }))
  const lowThumb = useAnimatedStyle(() => ({
    position: "absolute",
    top: 0,
    transform: [{ translateX: (lowPos.get() / steps) * span }],
  }))
  const highThumb = useAnimatedStyle(() => ({
    position: "absolute",
    top: 0,
    transform: [{ translateX: (highPos.get() / steps) * span }],
  }))

  const adjust = (which: "low" | "high") => (event: AccessibilityActionEvent) => {
    const delta = event.nativeEvent.actionName === "increment" ? 1 : -1
    if (which === "low") onChange(Math.min(Math.max(0, low + delta), high), high)
    else onChange(low, Math.max(Math.min(steps, high + delta), low))
  }

  const thumbLook = {
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surface,
    boxShadow: "0 1px 4px rgba(13, 13, 15, 0.3)",
  } as const
  return (
    <View testID={testID} style={{ height: THUMB }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View
        className="bg-border absolute rounded-pill"
        style={{ left: THUMB / 2, right: THUMB / 2, top: (THUMB - TRACK) / 2, height: TRACK }}
      />
      {width > 0 ? (
        <>
          <Animated.View style={fill}>
            <View style={{ flex: 1, borderRadius: TRACK / 2, backgroundColor: color.inverse }} />
          </Animated.View>
          <GestureDetector gesture={pans.low}>
            <Animated.View
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel={`${label}, minimum`}
              accessibilityValue={{ text: describe(low) }}
              accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
              onAccessibilityAction={adjust("low")}
              style={lowThumb}
            >
              <View style={thumbLook} />
            </Animated.View>
          </GestureDetector>
          <GestureDetector gesture={pans.high}>
            <Animated.View
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel={`${label}, maximum`}
              accessibilityValue={{ text: describe(high) }}
              accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
              onAccessibilityAction={adjust("high")}
              style={highThumb}
            >
              <View style={thumbLook} />
            </Animated.View>
          </GestureDetector>
        </>
      ) : null}
    </View>
  )
}
