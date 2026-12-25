import { ActivityIndicator, View } from "react-native"

import { GlassFill } from "@/components/ui/glass"
import { Icon, type IconName } from "@/components/ui/icon"
import { PressableScale, type PressableScaleProps } from "@/components/ui/pressable-scale"
import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"
import { cn } from "@/lib/cn"

/**
 * Buttons are neutral, never Safelight. `primary` is the ink pill: black on light, white on dark.
 * `secondary` is its outline twin, same weight.
 */
const variants = {
  primary: { container: "bg-inverse", text: "onInverse", icon: "onInverse" },
  /** `primary` for a button on an ink panel (`bg-inverse`), where the ink pill would vanish. */
  onInk: { container: "bg-onInverse", text: "inverse", icon: "inverse" },
  /** Glass over the page, with a hairline edge. */
  secondary: { container: "bg-transparent border border-text/20", text: "default", icon: "text" },
  ghost: { container: "bg-transparent", text: "default", icon: "text" },
  destructive: { container: "bg-danger", text: "onDanger", icon: "onDanger" },
} as const

type ButtonProps = Omit<PressableScaleProps, "children"> & {
  label: string
  variant?: keyof typeof variants
  size?: "lg" | "md" | "sm"
  loading?: boolean
  icon?: IconName
  iconPosition?: "left" | "right"
}

export function Button({
  label,
  variant = "primary",
  size = "lg",
  loading = false,
  disabled,
  icon,
  iconPosition = "left",
  className,
  accessibilityLabel,
  ...rest
}: ButtonProps) {
  const { color } = useTokens()
  const v = variants[variant]
  const inactive = disabled || loading
  const iconEl = icon ? <Icon name={icon} size={size === "sm" ? 16 : 18} tone={v.icon} /> : null
  const spinnerColor =
    variant === "primary" ? color.onInverse
      : variant === "onInk" ? color.inverse
        : variant === "destructive" ? color.onDanger
          : color.text

  return (
    <PressableScale
      haptic="tap"
      disabled={inactive}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!inactive, busy: loading }}
      className={cn(
        "flex-row items-center justify-center gap-2 rounded-pill px-6",
        size === "lg" ? "min-h-[54px]" : size === "md" ? "min-h-11" : "min-h-9",
        v.container,
        disabled && !loading && "opacity-50",
        className,
      )}
      {...rest}
    >
      {variant === "secondary" ? <GlassFill enabled={!inactive} /> : null}
      {loading ? (
        <ActivityIndicator color={spinnerColor} />
      ) : (
        <View className="flex-row items-center gap-2">
          {iconPosition === "left" ? iconEl : null}
          <Text variant={size === "lg" ? "body-strong" : "label"} tone={v.text} numberOfLines={1}>
            {label}
          </Text>
          {iconPosition === "right" ? iconEl : null}
        </View>
      )}
    </PressableScale>
  )
}
