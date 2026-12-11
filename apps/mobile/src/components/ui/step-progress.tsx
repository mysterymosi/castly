import { View } from "react-native"

import { Text } from "@/components/ui/text"
import { cn } from "@/lib/cn"

type StepProgressProps = {
  /** 1-based. */
  step: number
  total: number
  /** Optional name for the flow, shown after the count: "STEP 1 OF 4 · BOOKER PROFILE". */
  flow?: string
  className?: string
}

/** Segmented step rail with a slate label underneath. */
export function StepProgress({ step, total, flow, className }: StepProgressProps) {
  const label = `Step ${step} of ${total}${flow ? ` · ${flow}` : ""}`
  return (
    <View
      className={cn("gap-2.5", className)}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 1, max: total, now: step }}
    >
      <View className="flex-row gap-1">
        {Array.from({ length: total }, (_, index) => (
          <View key={index} className={cn("h-[3px] flex-1", index < step ? "bg-text" : "bg-border")} />
        ))}
      </View>
      <Text variant="caption" tone="muted" importantForAccessibility="no">
        {label}
      </Text>
    </View>
  )
}
