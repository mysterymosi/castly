import { View } from "react-native"

import { Button } from "@/components/ui/button"
import { Icon, type IconName } from "@/components/ui/icon"
import { Text } from "@/components/ui/text"
import { cn } from "@/lib/cn"

export { LoadingState, Skeleton } from "@/components/ui/skeleton"

export function EmptyState({
  icon,
  title,
  body,
  actionLabel,
  onAction,
  className,
}: {
  icon: IconName
  title: string
  body?: string
  actionLabel?: string
  onAction?: () => void
  className?: string
}) {
  return (
    <View className={cn("items-center gap-3 px-6 py-10", className)}>
      <View className="h-14 w-14 items-center justify-center rounded-pill bg-surfaceMuted">
        <Icon name={icon} size={24} tone="textMuted" />
      </View>
      <Text variant="title-sm" className="text-center">
        {title}
      </Text>
      {body ? (
        <Text variant="body-sm" tone="muted" className="text-center">
          {body}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Button label={actionLabel} size="md" variant="secondary" onPress={onAction} className="mt-2" />
      ) : null}
    </View>
  )
}

export function ErrorState({
  message,
  onRetry,
  className,
}: {
  message: string
  onRetry?: () => void
  className?: string
}) {
  return (
    <View className={cn("flex-1 items-center justify-center gap-3 px-6", className)} accessibilityRole="alert">
      <View className="h-14 w-14 items-center justify-center rounded-pill bg-surfaceMuted">
        <Icon name="warning" size={24} tone="dangerText" />
      </View>
      <Text variant="title-sm" className="text-center">
        Something went wrong
      </Text>
      <Text variant="body-sm" tone="muted" className="text-center">
        {message}
      </Text>
      {onRetry ? (
        <Button label="Try again" icon="refresh" size="md" variant="secondary" onPress={onRetry} className="mt-2" />
      ) : null}
    </View>
  )
}

/** Inline error banner for failures that don't replace the whole screen. */
export function InlineError({ message, className }: { message: string; className?: string }) {
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      className={cn("flex-row items-start gap-2 rounded-lg border border-dangerText/40 bg-danger/10 p-3", className)}
    >
      <Icon name="warning" size={16} tone="dangerText" />
      <Text variant="body-sm" tone="danger" className="flex-1">
        {message}
      </Text>
    </View>
  )
}
