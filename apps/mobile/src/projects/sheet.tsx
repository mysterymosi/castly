import { router } from "expo-router"
import { Pressable, View } from "react-native"

import { Icon } from "@/components/ui/icon"
import { Text } from "@/components/ui/text"
import { cn } from "@/lib/cn"

/** A page sheet starts below the status bar: only the home indicator needs room. */
export const SHEET_EDGES: ("top" | "bottom")[] = ["bottom"]

/** The page sheet's bar: Cancel (or an X), the title, and the confirming action (hidden without `onSave`). */
export function SheetHeader({
  title,
  canSave,
  onSave,
  saveLabel = "Save",
  closeIcon = false,
}: {
  title: string
  canSave?: boolean
  onSave?: () => void
  saveLabel?: string
  /** An X in place of the "Cancel" word. */
  closeIcon?: boolean
}) {
  return (
    <View className="flex-row items-center justify-between px-2" style={{ height: 50 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={closeIcon ? "Close" : undefined}
        onPress={() => router.back()}
        className="min-h-touch justify-center px-2.5 active:opacity-60"
        style={{ minWidth: 64 }}
      >
        {closeIcon ? <Icon name="close" size={22} /> : <Text variant="body">Cancel</Text>}
      </Pressable>
      <Text variant="body-strong" accessibilityRole="header">
        {title}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !canSave }}
        disabled={!canSave}
        onPress={onSave}
        className={cn("min-h-touch items-end justify-center px-2.5 active:opacity-60", !canSave && "opacity-40")}
        style={{ minWidth: 64, opacity: onSave ? undefined : 0 }}
      >
        <Text variant="body-strong">{saveLabel}</Text>
      </Pressable>
    </View>
  )
}
