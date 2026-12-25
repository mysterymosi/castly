import { router } from "expo-router"
import { useState } from "react"
import { ScrollView, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { FadeIn } from "react-native-reanimated"

import { authApi } from "@/auth/client"
import { errorMessage, useSession } from "@/auth/session-provider"
import { AnimatedView } from "@/components/ui/animated"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Screen } from "@/components/ui/screen"
import { Skeleton, SkeletonHandoff, SkeletonLine } from "@/components/ui/skeleton"
import { EmptyState, ErrorState, InlineError } from "@/components/ui/states"
import { Text } from "@/components/ui/text"
import { markPreviewRequested } from "@/lib/measure"
import { ModeTitle } from "@/mode/mode-title"
import { SettingsButton } from "@/settings/settings-button"
import { studioApi } from "@/studio/api"
import { HubRows, PreviewButton, ProgressCard, StudioCover } from "@/studio/hub"
import { useStudio } from "@/studio/studio-provider"
import { queryClient, trpcQuery } from "@/trpc/query-client"

function HubSkeleton() {
  return (
    <View className="gap-4 px-5">
      <Skeleton style={{ height: 190 }} className="w-full" />
      <View
        className="border-border bg-surface border"
        style={{ paddingVertical: 14, paddingHorizontal: 16, gap: 10 }}
      >
        <SkeletonLine lineHeight={18} width="58%" />
        <Skeleton style={{ height: 6 }} className="w-full" />
        <SkeletonLine lineHeight={18} width="80%" />
      </View>
      <View className="border-text border-t">
        {(["24%", "34%", "28%", "22%", "30%"] as const).map((width) => (
          <View
            key={width}
            className="border-border justify-center border-b"
            style={{ minHeight: 59 }}
          >
            <SkeletonLine lineHeight={19} width={width} />
            <SkeletonLine lineHeight={16} width="52%" />
          </View>
        ))}
      </View>
    </View>
  )
}

function EnableTalent() {
  const { refreshMe } = useSession()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function enable() {
    setPending(true)
    setError(null)
    try {
      await authApi.enableMode("talent")
      await refreshMe()
      await queryClient.invalidateQueries(trpcQuery.talent.pathFilter())
    } catch (caught) {
      setError(errorMessage(caught, "Could not enable talent mode"))
    } finally {
      setPending(false)
    }
  }

  return (
    <Screen
      edges={["top"]}
      header={<StudioHeader />}
      contentClassName="justify-center"
    >
      <EmptyState
        icon="star"
        title="Turn on talent mode"
        body="The studio is where talent builds the portfolio and decision card bookers see."
      />
      <Button
        label="Enable talent mode"
        loading={pending}
        onPress={enable}
        className="mx-6"
      />
      {error ? <InlineError message={error} className="mx-6 mt-4" /> : null}
    </Screen>
  )
}

/**
 * The tab's header: the title (which switches mode), then Preview once there's a card to preview,
 * and the gear for Settings.
 */
function StudioHeader({ preview = false }: { preview?: boolean }) {
  return (
    <View
      className="flex-row items-end justify-between gap-3"
      style={{ paddingTop: 18, paddingHorizontal: 20, paddingBottom: 12 }}
    >
      <ModeTitle title="Studio" />
      <View className="flex-row items-center gap-2">
        {preview ? (
          <PreviewButton
            onPress={() => {
              markPreviewRequested()
              router.push("/studio/preview")
            }}
          />
        ) : null}
        <SettingsButton />
      </View>
    </View>
  )
}

function QuickStartPrompt() {
  return (
    <AnimatedView entering={FadeIn.duration(220)} className="gap-4 pt-2">
      <View className="bg-inverse gap-5 rounded-xl p-6">
        <View className="rounded-pill h-12 w-12 items-center justify-center bg-accent">
          <Icon name="sparkle" size={22} tone="onAccent" />
        </View>
        <View className="gap-2">
          <Text variant="title" tone="onInverse">
            Set up your portfolio
          </Text>
          <Text variant="body-sm" tone="onInverse" className="opacity-80">
            Five short steps: your name, city, a one-line bio, your top skills
            and three photos.
          </Text>
        </View>
        <Button
          label="Start quick start"
          variant="onInk"
          icon="arrow-right"
          iconPosition="right"
          onPress={() => router.push("/studio/quick-start")}
        />
      </View>
    </AnimatedView>
  )
}

export default function StudioHub() {
  const { me } = useSession()
  const studio = useStudio()
  const insets = useSafeAreaInsets()

  if (!me?.modes.includes("talent")) return <EnableTalent />

  const { state, loadError, actionError, pending, reload, run } =
    studio

  if (!state && loadError) {
    return (
      <Screen edges={["top"]} header={<StudioHeader />}>
        <ErrorState message={loadError} onRetry={reload} />
      </Screen>
    )
  }

  const quickStartDone = !!state?.talent.profile.quickStartCompletedAt

  return (
    // The status bar area stays page-coloured; the hub scrolls beneath it, not under it.
    <View className="bg-bg flex-1" style={{ paddingTop: insets.top }}>
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        <StudioHeader preview={quickStartDone} />

        <SkeletonHandoff
          loading={!state}
          label="Loading studio"
          skeleton={<HubSkeleton />}
        >
          {!state ? null : !quickStartDone ? (
            <View className="px-5">
              <QuickStartPrompt />
            </View>
          ) : (
            <>
              {actionError ? (
                <InlineError message={actionError} className="mx-5 mb-4" />
              ) : null}
              <StudioCover state={state} />
              <ProgressCard
                state={state}
                publishing={pending === "publish"}
                onPublish={() =>
                  void run(
                    "publish",
                    () => studioApi.publish(),
                    "Could not publish"
                  )
                }
              />
              <HubRows state={state} />
            </>
          )}
        </SkeletonHandoff>
      </ScrollView>
    </View>
  )
}
