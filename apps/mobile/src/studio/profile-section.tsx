import type { ReactNode } from "react"
import { Pressable, View } from "react-native"

import { Icon } from "@/components/ui/icon"
import { Text } from "@/components/ui/text"
import { cn } from "@/lib/cn"

const field = "min-h-[60px] flex-row items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3"

/** Tappable field box: `+` while empty, `>` once it holds something. */
export function FieldBox({
  filled,
  accessibilityLabel,
  onPress,
  children,
}: {
  filled: boolean
  accessibilityLabel: string
  onPress: () => void
  children: ReactNode
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={filled ? "Edit" : "Add"}
      onPress={onPress}
      className={cn(field, "active:opacity-70")}
    >
      <View className="flex-1">{children}</View>
      <Icon name={filled ? "chevron-right" : "plus"} size={filled ? 18 : 22} tone="text" />
    </Pressable>
  )
}

/** "Add your …" while empty. */
export function AddField({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <FieldBox filled={false} accessibilityLabel={label} onPress={onPress}>
      <Text variant="body">{label}</Text>
    </FieldBox>
  )
}
