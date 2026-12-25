import { useEffect, type Ref } from "react"
import { TextInput, View } from "react-native"
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated"

import { Text } from "@/components/ui/text"

type CodeFieldProps = {
  ref?: Ref<TextInput>
  length: number
  value: string
  onChange: (digits: string) => void
  /** Counts failed attempts: each new one shakes the field. */
  failures: number
  accessibilityHint: string
}

/** One pill of dashes that fill with digits. A hidden input over it takes typing and autofill. */
export function CodeField({ ref, length, value, onChange, failures, accessibilityHint }: CodeFieldProps) {
  const reduceMotion = useReducedMotion()
  const x = useSharedValue(0)

  useEffect(() => {
    if (failures === 0 || reduceMotion) return
    const step = { duration: 55 }
    x.set(
      withSequence(
        withTiming(-9, step),
        withRepeat(withSequence(withTiming(9, step), withTiming(-6, step)), 2),
        withTiming(0, step)
      )
    )
  }, [failures, reduceMotion, x])

  const shake = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }))

  return (
    <Animated.View style={shake}>
      <View className="h-[68px] flex-row items-center rounded-[28px] bg-surfaceMuted px-6">
        {Array.from({ length }, (_, index) => {
          const digit = value[index]
          return (
            <View
              key={index}
              className="w-[30px] items-center justify-center"
              importantForAccessibility="no-hide-descendants"
              accessibilityElementsHidden
            >
              {digit ? (
                <Animated.View entering={FadeInDown.duration(120)}>
                  <Text variant="display-sm" className="tabular-nums" maxFontSizeMultiplier={1}>
                    {digit}
                  </Text>
                </Animated.View>
              ) : (
                <View className="h-[3px] w-[15px] bg-textMuted/60" />
              )}
              {index === value.length ? <Caret /> : null}
            </View>
          )
        })}
        <TextInput
          ref={ref}
          value={value}
          onChangeText={(next) => onChange(next.replace(/\D/g, "").slice(0, length))}
          autoFocus
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          inputMode="numeric"
          keyboardType="number-pad"
          maxLength={length}
          accessibilityLabel="Six-digit verification code"
          accessibilityHint={accessibilityHint}
          caretHidden
          // Not opacity 0: iOS gives such a view no taps and hides it from VoiceOver.
          className="absolute inset-0 text-transparent opacity-[0.02]"
        />
      </View>
    </Animated.View>
  )
}

/** Blinks before the next empty place. */
function Caret() {
  const opacity = useSharedValue(1)
  useEffect(() => {
    opacity.set(
      withRepeat(
        withSequence(withTiming(1, { duration: 500 }), withTiming(0, { duration: 80 }), withTiming(0, { duration: 420 })),
        -1
      )
    )
  }, [opacity])
  const style = useAnimatedStyle(() => ({ position: "absolute", left: 0, opacity: opacity.get() }))
  return (
    <Animated.View style={style}>
      <View className="h-8 w-0.5 bg-accent" />
    </Animated.View>
  )
}
