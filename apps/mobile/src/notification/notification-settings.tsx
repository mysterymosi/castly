import { useMutation, useQuery } from "@tanstack/react-query"
import { ActivityIndicator, Linking, Platform } from "react-native"

import { ListRow, ListSection } from "@/components/ui/list"
import { InlineError } from "@/components/ui/states"
import { Switch } from "@/components/ui/switch"
import { useTokens } from "@/hooks/use-tokens"
import { queryClient, trpcQuery } from "@/trpc/query-client"

import { pushDeviceOptions } from "./device-query"
import { syncPushDevice } from "./push"

const icons = {
  interest: "star",
  match: "card",
  message: "message",
  brief: "brief",
  open_role: "briefcase",
  verification: "verified",
} as const

const labels = {
  interest: "New interests",
  match: "New matches",
  message: "New messages",
  brief: "Role briefs",
  open_role: "New open roles",
  verification: "Verification updates",
}

export function NotificationSettings({
  userId,
  disabled,
}: {
  userId: string
  disabled: boolean
}) {
  if (Platform.OS === "web") return null
  return <NativeNotificationSettings userId={userId} disabled={disabled} />
}

function NativeNotificationSettings({
  userId,
  disabled,
}: {
  userId: string
  disabled: boolean
}) {
  const { color } = useTokens()
  const deviceOptions = pushDeviceOptions(userId)
  const device = useQuery(deviceOptions)
  const preferencesOptions = trpcQuery.notification.preferences.queryOptions()
  const preferences = useQuery(preferencesOptions)
  const enable = useMutation({
    mutationFn: () => syncPushDevice(true),
    onSuccess: (status) =>
      queryClient.setQueryData(deviceOptions.queryKey, status),
  })
  const save = useMutation(
    trpcQuery.notification.setPreference.mutationOptions({
      onSuccess: (updated) => {
        queryClient.setQueryData(preferencesOptions.queryKey, (current) =>
          current?.map((item) =>
            item.category === updated.category ? updated : item
          )
        )
      },
    })
  )

  if (device.data === "unavailable") return null

  return (
    <ListSection title="Notifications">
      {device.isPending ? (
        <ListRow icon="bell" title="Push notifications" subtitle="Checking this device…" />
      ) : null}
      {device.data === "enable" || device.isError ? (
        <ListRow
          icon="bell"
          title="Push notifications"
          subtitle="Off on this device. Tap to turn on."
          disabled={disabled || enable.isPending}
          trailing={enable.isPending ? <ActivityIndicator color={color.text} /> : undefined}
          onPress={() => enable.mutate()}
        />
      ) : null}
      {device.data === "settings" ? (
        <ListRow
          icon="bell"
          title="Push notifications"
          subtitle="Off in your device settings"
          value="Settings"
          disabled={disabled}
          onPress={() => void Linking.openSettings()}
        />
      ) : null}
      {enable.isError ? (
        <InlineError
          message="Could not enable push. Try again when you’re online."
          className="mx-5 my-2"
        />
      ) : null}
      {/* The API can add a category before this build knows its name. */}
      {preferences.data?.filter((item) => item.category in labels).map((item) => (
        <ListRow
          key={item.category}
          icon={icons[item.category]}
          title={labels[item.category]}
          subtitle={
            item.category === "brief" && item.enabled && item.cadence === "weekly"
              ? "In a weekly digest"
              : item.category === "open_role" && item.enabled && item.frequencyCap === 1
                ? "For talent, at most one a day"
                : undefined
          }
          trailing={
            <Switch
              accessibilityLabel={labels[item.category]}
              // Shows the choice while it saves; a failed save slides back.
              value={
                save.isPending && save.variables.category === item.category
                  ? save.variables.enabled
                  : item.enabled
              }
              disabled={disabled || save.isPending}
              onValueChange={(enabled) => save.mutate({ ...item, enabled })}
            />
          }
        />
      ))}
      {preferences.isError ? (
        <ListRow
          icon="refresh"
          title="Retry loading preferences"
          disabled={disabled}
          accessory="none"
          onPress={() => void preferences.refetch()}
        />
      ) : null}
      {save.isError ? (
        <InlineError
          message="Could not save your notification preferences."
          className="mx-5 my-2"
        />
      ) : null}
    </ListSection>
  )
}
