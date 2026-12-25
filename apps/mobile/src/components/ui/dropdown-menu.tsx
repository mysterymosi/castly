import { shadow } from "@workspace/ui-tokens"
import { useEffect } from "react"
import { BackHandler, Pressable, View } from "react-native"
import Animated, {
  Easing,
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated"

import { Icon, type IconName } from "@/components/ui/icon"
import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"
import { haptics } from "@/lib/haptics"

const BUTTON = 40
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1)

/** 0 closed, 1 open. Springs out, leaves quicker than it came. */
function useOpenProgress(open: boolean) {
  const reduceMotion = useReducedMotion()
  const progress = useSharedValue(open ? 1 : 0)
  useEffect(() => {
    progress.set(
      open && !reduceMotion
        ? withSpring(1, { duration: 320, dampingRatio: 0.8 })
        : // `Never`: with reduced motion this is only a fade, which should still play.
          withTiming(open ? 1 : 0, { duration: 140, easing: EASE_OUT, reduceMotion: ReduceMotion.Never })
    )
  }, [open, reduceMotion, progress])
  return progress
}

/** The plus that opens a `DropdownMenu`; it turns into a cross while the menu is open. */
export function MenuButton({
  open,
  onPress,
  accessibilityLabel,
  testID,
}: {
  open: boolean
  onPress: () => void
  accessibilityLabel: string
  testID?: string
}) {
  const progress = useOpenProgress(open)
  const turn = useAnimatedStyle(() => ({ transform: [{ rotate: `${progress.get() * 45}deg` }] }))
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ expanded: open }}
      onPress={() => {
        haptics.selection()
        onPress()
      }}
      hitSlop={4}
      testID={testID}
      className="items-center justify-center rounded-pill border border-border bg-surface active:opacity-80"
      style={{ width: BUTTON, height: BUTTON }}
    >
      <Animated.View style={turn}>
        <Icon name="plus" size={22} />
      </Animated.View>
    </Pressable>
  )
}

export type MenuItem = {
  key: string
  label: string
  icon: IconName
  onPress: () => void
}

/**
 * A menu that grows out of the button above its top-left corner. Render it last in a full-screen
 * parent: it covers that parent while open, so a tap anywhere else closes it. Any number of items.
 */
export function DropdownMenu({
  open,
  onClose,
  items,
  top,
  left,
}: {
  open: boolean
  onClose: () => void
  items: MenuItem[]
  /** Where the menu's top-left corner sits in the parent. */
  top: number
  left: number
}) {
  const { color } = useTokens()
  const reduceMotion = useReducedMotion()
  const progress = useOpenProgress(open)

  useEffect(() => {
    if (!open) return
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose()
      return true
    })
    return () => sub.remove()
  }, [open, onClose])

  // Every style lives in the animated style: NativeWind drops plain ones passed beside it.
  const style = useAnimatedStyle(() => ({
    position: "absolute",
    top,
    left,
    minWidth: 248,
    padding: 6,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surface,
    boxShadow: shadow.raised,
    transformOrigin: "top left",
    opacity: interpolate(progress.get(), [0, 0.6], [0, 1], "clamp"),
    transform: reduceMotion
      ? []
      : [
          { translateY: interpolate(progress.get(), [0, 1], [-8, 0]) },
          { scale: interpolate(progress.get(), [0, 1], [0.86, 1]) },
        ],
  }))

  return (
    <View
      className="absolute inset-0"
      style={{ zIndex: 20 }}
      pointerEvents={open ? "auto" : "none"}
      accessibilityViewIsModal={open}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
      aria-hidden={!open}
      onAccessibilityEscape={onClose}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close menu"
        focusable={open}
        onPress={onClose}
        className="absolute inset-0"
      />
      <Animated.View style={style} accessibilityRole="menu">
        {items.map((item) => (
          <Pressable
            key={item.key}
            accessibilityRole="menuitem"
            focusable={open}
            onPress={() => {
              haptics.selection()
              onClose()
              item.onPress()
            }}
            className="min-h-14 flex-row items-center gap-3.5 rounded-xl px-3.5 active:bg-surfaceMuted"
            testID={`menu-${item.key}`}
          >
            <Icon name={item.icon} size={24} />
            <Text variant="title-sm">{item.label}</Text>
          </Pressable>
        ))}
      </Animated.View>
    </View>
  )
}
