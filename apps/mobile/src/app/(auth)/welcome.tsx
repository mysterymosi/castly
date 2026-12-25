import { palette } from "@workspace/ui-tokens"
import { router, useFocusEffect } from "expo-router"
import { useCallback, useEffect, useState, type ReactNode } from "react"
import { BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from "react-native"
import { Gesture, GestureDetector } from "react-native-gesture-handler"
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg"
import { scheduleOnRN } from "react-native-worklets"

import { Logo } from "@/components/brand/logo"
import { Button } from "@/components/ui/button"
import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"
import type { ActiveMode } from "@/mode/active-mode"
import { fall, slide } from "@/onboarding/motion"
import { Portrait } from "@/onboarding/portrait"
import { displayLine } from "@/theme/display-line"

/** Space left under the headline once the panel is up: just the grabber. */
const GRABBER_SPACE = 40
/** The large Button's height. */
const START = 54
const PANEL_RADIUS = 44
/** Tallest the portrait gets, so it stays a drawing rather than a poster on a tablet. */
const PORTRAIT_MAX = 400
/** The portrait moves this much less than the panel, so it trails it as it slides. */
const PARALLAX = 0.1

function startSignup(intent: ActiveMode) {
  router.push({ pathname: "/email", params: { mode: "signup", intent } })
}

/**
 * The first screen. It lands as a full-screen panel: "Seen properly.",
 * one line drawing and Get started. The button (or a swipe up) slides the panel up to uncover
 * the ways in: a door for each side of Castly, and sign in. The side chosen is carried through
 * sign-up, so the app opens on the studio or the deck (`auth/session-provider`).
 */
export default function WelcomeScreen() {
  const { scheme, color } = useTokens()
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const reduceMotion = useReducedMotion()
  const [open, setOpen] = useState(false)
  const [actionsHeight, setActionsHeight] = useState(0)

  /** 0: the full-screen panel. 1: slid up, with the ways in uncovered. */
  const progress = useSharedValue(0)
  const from = useSharedValue(0)

  const startArea = START + 36 + Math.max(insets.bottom + 20, 44)
  // The panel's foot rises further than its content, closing up the space the button leaves.
  const slack = startArea - GRABBER_SPACE

  const toggle = useCallback(
    (next: boolean) => {
      setOpen(next)
      progress.set(reduceMotion ? withTiming(next ? 1 : 0, { duration: 200 }) : slide(next ? 1 : 0))
    },
    [progress, reduceMotion]
  )

  useFocusEffect(
    useCallback(() => {
      if (!open) return
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        toggle(false)
        return true
      })
      return () => sub.remove()
    }, [open, toggle])
  )

  const pan = Gesture.Pan()
    .enabled(actionsHeight > 0)
    .activeOffsetY([-10, 10])
    .onStart(() => {
      from.set(progress.get())
    })
    .onUpdate((event) => {
      const next = from.get() - event.translationY / actionsHeight
      // Past either end the panel resists rather than stopping dead.
      progress.set(next > 1 ? 1 + (next - 1) * 0.15 : next < 0 ? next * 0.15 : next)
    })
    .onEnd((event) => {
      const velocity = -event.velocityY / actionsHeight
      const next = Math.abs(event.velocityY) > 400 ? velocity > 0 : progress.get() > 0.5
      progress.set(slide(next ? 1 : 0, velocity))
      scheduleOnRN(setOpen, next)
    })

  const panelStyle = useAnimatedStyle(() => ({
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height,
    transform: [{ translateY: -progress.get() * actionsHeight }],
  }))
  const contentStyle = useAnimatedStyle(() => ({
    flex: 1,
    transform: [{ translateY: progress.get() * slack }],
  }))
  const startStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.35], [1, 0], "clamp"),
    transform: [{ scale: interpolate(progress.get(), [0, 0.5], [1, 0.9], "clamp") }],
  }))
  const grabberStyle = useAnimatedStyle(() => ({
    position: "absolute",
    bottom: 12,
    alignSelf: "center",
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: color.borderStrong,
    opacity: interpolate(progress.get(), [0.4, 1], [0, 1], "clamp"),
  }))
  const actionsStyle = useAnimatedStyle(() => ({
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    opacity: interpolate(progress.get(), [0.1, 0.8], [0, 1], "clamp"),
  }))
  // The headline would be cut off by the top of the screen as the panel rises, so it fades first.
  const headlineStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.45], [1, 0], "clamp"),
  }))
  const portraitStyle = useAnimatedStyle(() => ({
    flex: 1,
    transform: [{ translateY: progress.get() * actionsHeight * PARALLAX }],
  }))

  return (
    <View className="flex-1 overflow-hidden bg-bg">
      <Animated.View
        style={actionsStyle}
        pointerEvents={open ? "auto" : "none"}
        accessibilityElementsHidden={!open}
        importantForAccessibility={open ? "auto" : "no-hide-descendants"}
      >
        <View
          className="gap-3 px-6 pt-6"
          style={{ paddingBottom: Math.max(insets.bottom, 16) }}
          onLayout={(event) => setActionsHeight(Math.round(event.nativeEvent.layout.height))}
        >
          <Text
            variant="body"
            className="pb-3 text-center"
            // On black the muted grey is too faint for the pitch, so it gets a brighter one.
            style={{ color: scheme === "dark" ? palette.celluloidSoft : color.textMuted }}
          >
            Portfolios built for the work. Discovery built for the people who cast it.
          </Text>
          <Button label="Join as talent" onPress={() => startSignup("talent")} />
          <Button
            label="Join to book talent"
            variant="secondary"
            onPress={() => startSignup("booker")}
          />
          <View className="flex-row items-center justify-center gap-1.5">
            <Text variant="body-sm" tone="muted">
              Already on Castly?
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: "/email", params: { mode: "signin" } })}
              hitSlop={12}
              className="min-h-11 justify-center active:opacity-60"
            >
              <Text variant="label">Sign in</Text>
            </Pressable>
          </View>
          <Text variant="footnote" tone="muted" className="text-center">
            For people 18 and older.
          </Text>
        </View>
      </Animated.View>

      <GestureDetector gesture={pan}>
        <Animated.View style={panelStyle}>
          <View style={[styles.panel, { backgroundColor: color.surface }]}>
            <Animated.View style={contentStyle}>
              <Lamp width={width} height={height * 0.6} strength={scheme === "dark" ? 1 : 0.6} />
              <View className="items-center px-6" style={{ paddingTop: insets.top + 44 }}>
                <Animated.View style={headlineStyle}>
                  <Fall delay={150} distance={height * 0.4}>
                    <View className="items-center">
                      <Logo variant="lockup" size={20} wordmarkSize={20} />
                      <View
                        accessible
                        accessibilityRole="header"
                        accessibilityLabel="Seen properly."
                        className="items-center pt-4"
                      >
                        <Text variant="hero" className="tracking-[-2px]" style={displayLine(62, 60)}>
                          Seen
                        </Text>
                        {/* Padded: the italic p leans out of its box and would be clipped. */}
                        <Text variant="hero" italic className="px-3 tracking-[-2px]" style={displayLine(62, 60)}>
                          properly.
                        </Text>
                      </View>
                    </View>
                  </Fall>
                </Animated.View>
              </View>

              <Animated.View
                style={portraitStyle}
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <Fall delay={75} distance={height * 0.85} fill>
                  <View className="flex-1 justify-center px-12 pt-9">
                    <View style={{ flex: 1, maxHeight: PORTRAIT_MAX }}>
                      <Portrait />
                    </View>
                  </View>
                </Fall>
              </Animated.View>

              <View style={{ height: startArea, paddingTop: 36, paddingHorizontal: 24 }}>
                <Animated.View style={startStyle} pointerEvents={open ? "none" : "auto"}>
                  <Fall delay={0} distance={height * 0.9}>
                    {/* A plain wrapper carries the width: the Button fills whatever holds it. */}
                    <View style={{ width: 200, alignSelf: "center" }}>
                      <Button
                        label="Get started"
                        className="px-4"
                        accessibilityHint="Shows the ways to join or sign in"
                        accessibilityElementsHidden={open}
                        importantForAccessibility={open ? "no-hide-descendants" : "auto"}
                        onPress={() => toggle(true)}
                      />
                    </View>
                  </Fall>
                </Animated.View>
              </View>
            </Animated.View>
            <Animated.View style={grabberStyle} />
          </View>
        </Animated.View>
      </GestureDetector>
    </View>
  )
}

/** Drops its children in from above on mount. */
function Fall({
  delay,
  distance,
  fill = false,
  children,
}: {
  delay: number
  distance: number
  /** Take all the space the parent has, rather than the children's own height. */
  fill?: boolean
  children: ReactNode
}) {
  const reduceMotion = useReducedMotion()
  const landed = useSharedValue(reduceMotion ? 1 : 0)
  useEffect(() => {
    landed.set(reduceMotion ? 1 : withDelay(fall.start + delay, fall.to(1)))
  }, [landed, reduceMotion, delay])
  const style = useAnimatedStyle(() => ({
    flex: fill ? 1 : undefined,
    transform: [{ translateY: -(1 - landed.get()) * distance }],
  }))
  return <Animated.View style={style}>{children}</Animated.View>
}

/** Safelight spilling in from above the screen. Softer on white, where it tints rather than lights. */
function Lamp({ width, height, strength }: { width: number; height: number; strength: number }) {
  return (
    <Svg width={width} height={height} style={{ position: "absolute", top: 0, left: 0 }} pointerEvents="none">
      <Defs>
        <RadialGradient id="lamp" cx="50%" cy="0%" rx="95%" ry="100%" fx="50%" fy="0%">
          <Stop offset="0" stopColor={palette.safelight} stopOpacity={0.42 * strength} />
          <Stop offset="0.45" stopColor={palette.safelight} stopOpacity={0.13 * strength} />
          <Stop offset="1" stopColor={palette.safelight} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width={width} height={height} fill="url(#lamp)" />
    </Svg>
  )
}

const styles = StyleSheet.create({
  panel: {
    flex: 1,
    overflow: "hidden",
    borderBottomLeftRadius: PANEL_RADIUS,
    borderBottomRightRadius: PANEL_RADIUS,
    borderCurve: "continuous",
  },
})
