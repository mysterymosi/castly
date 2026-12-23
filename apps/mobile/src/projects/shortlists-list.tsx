import { useQuery } from "@tanstack/react-query"
import { shortlistListSchema, type ShortlistSummary } from "@workspace/schema"
import { router } from "expo-router"
import { View } from "react-native"

import { errorMessage } from "@/auth/session-provider"
import { Card, PressableCard } from "@/components/ui/card"
import { Icon } from "@/components/ui/icon"
import { Skeleton, SkeletonHandoff, SkeletonLine } from "@/components/ui/skeleton"
import { EmptyState, ErrorState } from "@/components/ui/states"
import { Text } from "@/components/ui/text"
import { trpcQuery } from "@/trpc/query-client"

const talents = (n: number) => (n === 1 ? "1 talent" : `${n} talents`)

function ShortlistRow({ shortlist }: { shortlist: ShortlistSummary }) {
  const meta = [shortlist.projectName, talents(shortlist.entryCount)].filter(Boolean).join(" · ")
  return (
    <PressableCard
      accessibilityRole="button"
      accessibilityLabel={`${shortlist.name}, ${meta}`}
      onPress={() =>
        router.push({ pathname: "/projects/shortlist/[shortlistId]", params: { shortlistId: shortlist.id } })
      }
      className="flex-row items-center gap-3"
    >
      <View className="h-11 w-11 items-center justify-center rounded-pill bg-surfaceMuted">
        <Icon name={shortlist.roleId ? "film" : "bookmark"} size={20} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text variant="body-strong" numberOfLines={1}>
          {shortlist.name}
        </Text>
        <Text variant="footnote" tone="muted">
          {meta}
        </Text>
      </View>
      <Icon name="chevron-right" size={18} tone="textMuted" />
    </PressableCard>
  )
}

function ShortlistsSkeleton() {
  return (
    <View className="gap-3 pt-1">
      {[0, 1, 2, 3].map((i) => (
        <Card key={i} className="flex-row items-center gap-3">
          <Skeleton className="h-11 w-11 rounded-pill" />
          <View className="flex-1 gap-0.5">
            <SkeletonLine lineHeight={24} width={i % 2 ? "48%" : "64%"} />
            <SkeletonLine lineHeight={18} width="40%" />
          </View>
        </Card>
      ))}
    </View>
  )
}

/** Every shortlist the deck has built: Saved talent first, then one per role. */
export function ShortlistsList() {
  const listQuery = useQuery(trpcQuery.shortlist.list.queryOptions(undefined, { select: shortlistListSchema.parse }))

  if (!listQuery.data && listQuery.error) {
    return (
      <ErrorState
        className="py-10"
        message={errorMessage(listQuery.error, "Could not load your shortlists")}
        onRetry={() => void listQuery.refetch()}
      />
    )
  }
  if (!listQuery.data) {
    return <SkeletonHandoff loading label="Loading shortlists" skeleton={<ShortlistsSkeleton />} />
  }
  const { shortlists } = listQuery.data
  if (shortlists.length === 0) {
    return (
      <SkeletonHandoff loading={false}>
        <EmptyState
          icon="bookmark"
          title="No shortlists yet"
          body="Swipe right in Discover to shortlist talent. Open a role first to build that role's shortlist."
          actionLabel="Go to Discover"
          onAction={() => router.navigate("/discover")}
        />
      </SkeletonHandoff>
    )
  }
  return (
    <SkeletonHandoff loading={false}>
      <View className="gap-3 pt-1">
        {shortlists.map((shortlist) => (
          <ShortlistRow key={shortlist.id} shortlist={shortlist} />
        ))}
      </View>
    </SkeletonHandoff>
  )
}
