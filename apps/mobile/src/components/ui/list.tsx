import type { ReactNode } from "react"
import { Pressable, View } from "react-native"

import { Icon, type IconName } from "@/components/ui/icon"
import { Text } from "@/components/ui/text"
import { cn } from "@/lib/cn"

/**
 * A grouped settings list: full-bleed sections parted by a band, each with a quiet sentence-case
 * heading, and plain rows (icon, title, detail, value, chevron). No cards and no row dividers: the
 * band is the only rule. Used by Settings and the booker's Profile.
 */
export function ListSection({
  title,
  first = false,
  children,
}: {
  title?: string
  /** The first section has no band above it. */
  first?: boolean
  children: ReactNode
}) {
  return (
    <View>
      {first ? null : <View className="bg-surfaceMuted h-2" />}
      {title ? (
        <Text
          variant="label"
          tone="muted"
          accessibilityRole="header"
          className="px-5 pt-5 pb-1"
        >
          {title}
        </Text>
      ) : null}
      <View className={title ? "pb-2" : "py-2"}>{children}</View>
    </View>
  )
}

type Accessory = "chevron" | "check" | "none"

export function ListRow({
  icon,
  title,
  subtitle,
  value,
  accessory,
  trailing,
  tone = "default",
  onPress,
  accessibilityLabel,
  accessibilityHint,
  selected,
  disabled,
}: {
  icon?: IconName
  title: string
  /** A line under the title: a description, or a value too long to sit on the right. */
  subtitle?: string
  /** A short current value, right-aligned before the chevron. */
  value?: string
  /** Defaults to a chevron when the row does something, none when it doesn't. */
  accessory?: Accessory
  /** A control in place of the accessory, e.g. a switch. */
  trailing?: ReactNode
  tone?: "default" | "danger"
  onPress?: () => void
  accessibilityLabel?: string
  accessibilityHint?: string
  /** For a row in a choice list: announced as selected, and checked. */
  selected?: boolean
  disabled?: boolean
}) {
  const shown: Accessory = accessory ?? (onPress ? "chevron" : "none")
  const danger = tone === "danger"
  const body = (
    <>
      {icon ? (
        <Icon name={icon} size={24} tone={danger ? "dangerText" : "text"} />
      ) : null}
      <View className="flex-1 gap-0.5">
        <Text
          variant="body"
          tone={danger ? "danger" : "default"}
          numberOfLines={2}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text variant="footnote" tone="muted" numberOfLines={3}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text
          variant="body-sm"
          tone="muted"
          numberOfLines={1}
          className="max-w-[45%] text-right"
        >
          {value}
        </Text>
      ) : null}
      {trailing ??
        (shown === "chevron" ? (
          <Icon name="chevron-right" size={18} tone="textMuted" />
        ) : shown === "check" ? (
          selected ? (
            <Icon name="check" size={20} tone="text" />
          ) : (
            <View style={{ width: 20 }} />
          )
        ) : null)}
    </>
  )
  const rowClass = "min-h-14 flex-row items-center gap-4 px-5 py-3"

  if (!onPress) {
    return (
      <View
        className={rowClass}
        accessible={!trailing}
        accessibilityLabel={accessibilityLabel}
      >
        {body}
      </View>
    )
  }
  return (
    <Pressable
      accessibilityRole={shown === "check" ? "radio" : "button"}
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={
        accessibilityLabel ??
        [title, value ?? subtitle].filter(Boolean).join(", ")
      }
      accessibilityHint={accessibilityHint}
      disabled={disabled}
      onPress={onPress}
      className={cn(
        rowClass,
        "active:bg-surfaceMuted",
        disabled && "opacity-50"
      )}
    >
      {body}
    </Pressable>
  )
}
