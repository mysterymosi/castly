import { fontFamily, palette } from "@workspace/ui-tokens"
import { Image, type ImageSource } from "expo-image"
import { router, useFocusEffect } from "expo-router"
import { setStatusBarStyle } from "expo-status-bar"
import { useCallback, useState } from "react"
import { Text as RNText, Pressable, useWindowDimensions, View } from "react-native"
import { FadeIn, FadeInDown } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import Svg, { Path } from "react-native-svg"

import { Logo } from "@/components/brand/logo"
import { AnimatedView } from "@/components/ui/animated"
import { Button } from "@/components/ui/button"
import { Text } from "@/components/ui/text"
import { useScheme, useTokens } from "@/hooks/use-tokens"
import type { ActiveMode } from "@/mode/active-mode"
import { DarkScope } from "@/theme/dark-scope"
import { displayLine } from "@/theme/display-line"

/**
 * The contact sheet: three frames of the people Castly is for. `tone` is the frame's colour
 * until a photo is set, and stays behind it while the photo loads. These are photo stand-ins,
 * not brand colours, so they live here rather than in the tokens.
 */
const frames: { tone: string; source?: ImageSource }[] = [
  { tone: "#2B2420" }, // an actor on a film set
  { tone: "#1F2528" }, // a dancer mid-movement
  { tone: "#26221C" }, // a camera operator
]

/**
 * The contact sheet is 430pt tall, as designed. It gives way first on a short screen (as the
 * design's flex layout does in the canvas), down to SHEET_MIN; a tall screen's spare height goes
 * to the gap above the buttons.
 */
const SHEET_HEIGHT = 430
const SHEET_MIN = 280
/** The gap between frames: the strip of film between exposures. */
const FRAME_GAP = 3

function startSignup(intent: ActiveMode) {
  router.push({ pathname: "/email", params: { mode: "signup", intent } })
}

/**
 * The first screen, always on Projector black: a contact sheet under the viewfinder's crop marks,
 * the lockup, "Seen properly.", and one door for each side of Castly. The side chosen is carried
 * through sign-up, so the app opens on the studio or the deck (`auth/session-provider`).
 */
export default function WelcomeScreen() {
  const appScheme = useScheme()
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle("light", true)
      return () => setStatusBarStyle(appScheme === "dark" ? "light" : "dark", true)
    }, [appScheme])
  )

  return (
    <DarkScope className="bg-bg" style={{ flex: 1 }}>
      <WelcomeContent />
    </DarkScope>
  )
}

function WelcomeContent() {
  const { width } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [sheetHeight, setSheetHeight] = useState(SHEET_HEIGHT)

  return (
    <View className="flex-1">
      <View
        style={{ height: SHEET_HEIGHT, minHeight: SHEET_MIN, flexShrink: 1 }}
        onLayout={(event) => setSheetHeight(Math.round(event.nativeEvent.layout.height))}
      >
        <AnimatedView entering={FadeIn.duration(520)}>
          <ContactSheet width={width} height={sheetHeight} />
        </AnimatedView>
      </View>

      <View
        className="gap-3.5 px-6 pt-7"
        // Grows into spare height but never shrinks below its content: the sheet gives way.
        // 24 at the foot as designed: the footer row clears the home indicator without the full inset.
        style={{ flexGrow: 1, flexShrink: 0, paddingBottom: Math.max(insets.bottom - 10, 24) }}
      >
        <AnimatedView entering={FadeInDown.duration(420)}>
          <Logo variant="lockup" size={22} wordmarkSize={20} />
        </AnimatedView>
        <AnimatedView entering={FadeInDown.delay(60).duration(420)} className="gap-3.5">
          {/* Design: 48 / 0.96, tracked -1.2. */}
          <Text
            variant="hero"
            className="tracking-[-1.2px]"
            style={displayLine(48, 46)}
            accessibilityLabel="Seen properly."
          >
            Seen <RNText style={{ fontFamily: fontFamily.displayItalic }}>properly.</RNText>
          </Text>
          {/* Design: 16 / 1.45, regular, Celluloid soft. */}
          <Text
            variant="body"
            style={{ fontFamily: fontFamily.body, lineHeight: 23, color: palette.celluloidSoft }}
          >
            Portfolios built for the work. Discovery built for the people who cast it.
          </Text>
        </AnimatedView>

        <View className="flex-1" />

        <AnimatedView entering={FadeIn.delay(200).duration(320)} className="gap-3.5">
          <Button label="I’m talent — build my portfolio" onPress={() => startSignup("talent")} />
          <Button
            label="I’m booking — find talent"
            variant="secondary"
            onPress={() => startSignup("booker")}
          />
          <View className="flex-row items-center justify-between pt-1">
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: "/email", params: { mode: "signin" } })}
              hitSlop={8}
              className="min-h-11 justify-center active:opacity-60"
            >
              {/* The underline is drawn, not the font's: the design sets it 0.7pt below the
                  descender (CSS text-underline-offset), which React Native can't. Measured. */}
              <View>
                <Text variant="body-sm">Sign in</Text>
                <View
                  className="bg-text absolute left-0 right-0"
                  style={{ top: 20 + 2 / 3, height: 4 / 3 }}
                />
              </View>
            </Pressable>
            {/* Design: 11px caps, 1px tracking, Ash. */}
            <Text
              variant="caption"
              tone="muted"
              className="tracking-[1px]"
              style={{ fontSize: 11, lineHeight: 14 }}
              accessibilityLabel="Castly is for people 18 and older"
            >
              18+ only
            </Text>
          </View>
        </AnimatedView>
      </View>
    </View>
  )
}

/** One tall frame on the left, two stacked on the right, under four crop marks. Decorative. */
function ContactSheet({ width, height }: { width: number; height: number }) {
  const { color } = useTokens()
  const column = (width - FRAME_GAP) / 2
  const half = (height - FRAME_GAP) / 2
  // The crop marks: 32pt arms, 20pt in from each edge, as in the design.
  const inset = 20
  const arm = 32
  const right = width - inset
  const bottom = height - inset
  const marks = [
    `M${inset} ${inset + arm}V${inset}h${arm}`,
    `M${right - arm} ${inset}h${arm}v${arm}`,
    `M${right} ${bottom - arm}v${arm}h${-arm}`,
    `M${inset + arm} ${bottom}H${inset}v${-arm}`,
  ].join("")
  const [tall, upper, lower] = frames

  return (
    <View
      style={{ width, height }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View className="flex-1 flex-row" style={{ gap: FRAME_GAP }}>
        <Frame frame={tall} width={column} height={height} />
        <View style={{ gap: FRAME_GAP }}>
          <Frame frame={upper} width={column} height={half} />
          <Frame frame={lower} width={column} height={half} />
        </View>
      </View>
      <Svg
        width={width}
        height={height}
        style={{ position: "absolute", top: 0, left: 0 }}
        pointerEvents="none"
      >
        <Path d={marks} stroke={color.text} strokeWidth={2} fill="none" />
      </Svg>
    </View>
  )
}

function Frame({
  frame,
  width,
  height,
}: {
  frame: (typeof frames)[number] | undefined
  width: number
  height: number
}) {
  return (
    <View style={{ width, height, backgroundColor: frame?.tone }}>
      {frame?.source ? (
        <Image source={frame.source} style={{ width, height }} contentFit="cover" transition={200} />
      ) : null}
    </View>
  )
}
