import type { ReactNode } from "react"
import { View } from "react-native"

import { Button } from "@/components/ui/button"
import { Icon, type IconName } from "@/components/ui/icon"
import { Text } from "@/components/ui/text"

type NextBarProps = {
  onNext: () => void
  disabled?: boolean
  loading?: boolean
  /** Short reassurance centred above the button. */
  note?: string
  /** Icon before the note; `null` for none. */
  noteIcon?: IconName | null
  label?: string
  /** Secondary line under the button, e.g. a switch between sign in and sign up. */
  below?: ReactNode
}

/** Docked footer for step flows: a centred note above one full-width ink button. */
export function NextBar({
  onNext,
  disabled = false,
  loading = false,
  note,
  noteIcon = "lock",
  label = "Continue",
  below,
}: NextBarProps) {
  return (
    <View className="gap-3">
      {note ? (
        <View className="flex-row items-center justify-center gap-1.5">
          {noteIcon ? <Icon name={noteIcon} size={14} tone="textMuted" /> : null}
          <Text variant="footnote" tone="muted">
            {note}
          </Text>
        </View>
      ) : null}
      <Button variant="inverse" label={label} onPress={onNext} disabled={disabled} loading={loading} />
      {below}
    </View>
  )
}
