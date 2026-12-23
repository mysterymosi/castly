import { fontFamily } from "@workspace/ui-tokens"
import { Text, View, type ViewProps } from "react-native"
import Svg, { Circle, Path } from "react-native-svg"

import { useTokens } from "@/hooks/use-tokens"
import { displayLine } from "@/theme/display-line"

type LogoProps = Omit<ViewProps, "children"> & {
  /** `mark` and `wordmark` are kept separate so the name can change without touching the mark. */
  variant?: "mark" | "wordmark" | "lockup"
  /** Height in px. The wordmark's cap height roughly matches the mark in a lockup. */
  size?: number
  /** Colour of the crop marks and the wordmark. Defaults to the primary text colour. */
  color?: string
  /** The wordmark's font size, when a design sets it apart from the mark (line height matches). */
  wordmarkSize?: number
}

/**
 * The viewfinder: four crop marks framing one point of Safelight. The dot is the only coloured
 * part and never changes colour, whatever the ground.
 */
export function ViewfinderMark({ size, color, dotColor }: { size: number; color: string; dotColor: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <Path d="M4 16V4h12M32 4h12v12M44 32v12H32M16 44H4V32" stroke={color} strokeWidth={4} />
      <Circle cx={24} cy={24} r={7} fill={dotColor} />
    </Svg>
  )
}

export function Logo({
  variant = "lockup",
  size = 32,
  color,
  wordmarkSize,
  accessibilityLabel = "Castly",
  ...rest
}: LogoProps) {
  const { color: tokens } = useTokens()
  const ink = color ?? tokens.text

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      className="flex-row items-center gap-2"
      {...rest}
    >
      {variant !== "wordmark" ? <ViewfinderMark size={size} color={ink} dotColor={tokens.accent} /> : null}
      {variant !== "mark" ? (
        <Text
          // Decorative: the container carries the accessible name.
          accessible={false}
          importantForAccessibility="no"
          maxFontSizeMultiplier={1}
          style={{
            color: ink,
            fontFamily: fontFamily.display,
            // At a set size the box is the design's one-line height (line-height 1), tracked as
            // the canvas tracks it.
            ...(wordmarkSize
              ? { ...displayLine(wordmarkSize, wordmarkSize), letterSpacing: -wordmarkSize * 0.015 }
              : { fontSize: size * 1.15, lineHeight: size * 1.4, letterSpacing: -size * 0.017 }),
          }}
        >
          Castly
        </Text>
      ) : null}
    </View>
  )
}
