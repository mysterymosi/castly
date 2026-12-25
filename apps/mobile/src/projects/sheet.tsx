import { fontFamily } from "@workspace/ui-tokens"
import { router } from "expo-router"
import { Pressable, View, type TextStyle } from "react-native"

import { GlassFill } from "@/components/ui/glass"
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

/** The underlined name field that opens a create sheet. The colours come from the caller's theme. */
export function sheetNameStyle(ink: string): TextStyle {
  return {
    fontFamily: fontFamily.bodySemibold,
    fontSize: 21,
    letterSpacing: -0.4,
    color: ink,
    paddingTop: 4,
    paddingBottom: 10,
    borderBottomWidth: 1.5,
    borderBottomColor: ink,
  }
}

/** A 44pt choice: glass with a plus until picked, then ink with an X. One tap again clears it. */
export function ChoiceChip({
  label,
  selected,
  onPress,
  testID,
}: {
  label: string
  selected: boolean
  onPress: () => void
  testID?: string
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      className={cn(
        "h-11 flex-row items-center justify-center rounded-pill border px-4 active:opacity-70",
        selected ? "bg-inverse border-inverse" : "border-text/20",
      )}
      style={{ gap: 6 }}
    >
      {selected ? null : <GlassFill />}
      <Text variant="label" tone={selected ? "onInverse" : "default"} numberOfLines={1}>
        {label}
      </Text>
      <Icon name={selected ? "close" : "plus"} size={14} tone={selected ? "onInverse" : "text"} />
    </Pressable>
  )
}
