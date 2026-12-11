import { View } from "react-native"

import { Icon, type IconName } from "@/components/ui/icon"
import { PressableScale, type PressableScaleProps } from "@/components/ui/pressable-scale"
import { Text } from "@/components/ui/text"
import { cn } from "@/lib/cn"

type ChipProps = Omit<PressableScaleProps, "children"> & {
  label: string
  selected?: boolean
  icon?: IconName
  /** `lg` is the 44pt choice chip used for one-question steps (sign-up, booker setup). */
  size?: "md" | "lg"
}

/** Selectable pill: filled ink when selected, a hairline outline otherwise. */
export function Chip({ label, selected = false, icon, size = "md", className, disabled, ...rest }: ChipProps) {
  const large = size === "lg"
  const unselected = large
    ? disabled
      ? "border border-dashed border-border bg-transparent"
      : "border border-border bg-surface"
    : "border border-borderStrong bg-transparent"
  return (
    <PressableScale
      haptic="selection"
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected, disabled: !!disabled }}
      accessibilityLabel={label}
      disabled={disabled}
      // 40pt tall to read light; the slop keeps the touch target at 44pt.
      hitSlop={large ? 0 : 4}
      className={cn(
        "flex-row items-center gap-1.5 rounded-pill",
        large ? "min-h-11 px-4" : "min-h-10 px-3",
        selected ? "bg-inverse" : unselected,
        disabled && !selected && !large && "opacity-40",
        className,
      )}
      {...rest}
    >
      {selected ? (
        <Icon name="check" size={large ? 15 : 13} tone="onInverse" />
      ) : icon ? (
        <Icon name={icon} size={large ? 15 : 13} tone={disabled && large ? "textMuted" : "text"} />
      ) : null}
      <Text
        variant={large ? "body-sm" : "label"}
        tone={selected ? "onInverse" : disabled && large ? "muted" : "default"}
      >
        {label}
      </Text>
    </PressableScale>
  )
}

/** Non-interactive fact pill, e.g. highlight facts on the decision card. */
export function Tag({
  label,
  icon,
  className,
  inverted = false,
}: {
  label: string
  icon?: IconName
  className?: string
  inverted?: boolean
}) {
  return (
    <View
      className={cn(
        "min-h-8 flex-row items-center gap-1.5 self-start rounded-pill px-3 py-1",
        inverted ? "border border-onInverse/40 bg-inverse/60" : "border border-border bg-transparent",
        className,
      )}
    >
      {icon ? <Icon name={icon} size={13} tone={inverted ? "onInverse" : "textMuted"} /> : null}
      <Text variant="footnote" tone={inverted ? "onInverse" : "default"} numberOfLines={1}>
        {label}
      </Text>
    </View>
  )
}
