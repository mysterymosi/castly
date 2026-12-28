import { BottomSheet, RNHostView } from "@expo/ui"
import { useWindowDimensions, View } from "react-native"

import { Button } from "@/components/ui/button"
import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"

/** Shown once when a session's shortlist goal is met: a natural place to stop, or carry on. */
export function GoalSheet({
  open,
  target,
  listName,
  deckDone,
  onReview,
  onClose,
}: {
  open: boolean
  target: number
  /** The role being cast, or Saved talent. */
  listName: string
  /** No cards are left, so there is nothing to keep going with. */
  deckDone: boolean
  onReview: () => void
  onClose: () => void
}) {
  const { color } = useTokens()
  const { width } = useWindowDimensions()
  return (
    <BottomSheet isPresented={open} onDismiss={onClose} containerColor={color.surface} contentPadding={0}>
      <RNHostView matchContents>
        <View className="gap-4 px-5 pt-6 pb-10" style={{ width, backgroundColor: color.surface }}>
          <Text variant="title">You’ve shortlisted {target}</Text>
          <Text variant="body" tone="muted">
            That’s your goal for this session. They’re in {listName}, ready to review and compare.
          </Text>
          <View className="gap-2.5">
            <Button label="Review shortlist" onPress={onReview} />
            <Button label={deckDone ? "Close" : "Keep going"} variant="secondary" onPress={onClose} />
          </View>
        </View>
      </RNHostView>
    </BottomSheet>
  )
}
