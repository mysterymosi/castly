import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query"
import type { OpenRole } from "@workspace/schema"
import { router, useFocusEffect } from "expo-router"
import { useCallback, useState } from "react"
import { ActivityIndicator, FlatList, Pressable, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { useSession } from "@/auth/session-provider"
import { Card } from "@/components/ui/card"
import { Chip, Tag } from "@/components/ui/chip"
import { Screen } from "@/components/ui/screen"
import { CardSkeleton, SkeletonHandoff } from "@/components/ui/skeleton"
import { EmptyState, ErrorState, InlineError } from "@/components/ui/states"
import { Text } from "@/components/ui/text"
import { usePullToRefresh } from "@/hooks/use-pull-to-refresh"
import { useTokens } from "@/hooks/use-tokens"
import { dateRange, Kicker, rateRange } from "@/projects/ui"
import { errorMessage } from "@/trpc/client"
import { queryClient, trpcQuery } from "@/trpc/query-client"

const BRIEF_LINES = 4

function RoleCard({ role }: { role: OpenRole }) {
  const [open, setOpen] = useState(false)
  const dates = dateRange(role.shootStartsOn, role.shootEndsOn)
  const rate = rateRange(role.rateMin, role.rateMax)
  return (
    <Card className="gap-3">
      <View className="gap-1">
        <Kicker>{role.categoryName}</Kicker>
        <Text variant="title-sm">{role.name}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={role.brief}
        accessibilityHint={open ? "Shortens the brief" : "Shows the whole brief"}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
      >
        <Text variant="body-sm" numberOfLines={open ? undefined : BRIEF_LINES}>
          {role.brief}
        </Text>
      </Pressable>
      <View className="flex-row flex-wrap gap-2">
        <Tag icon="location" label={role.cityName} />
        <Tag icon="calendar" label={dates ?? "Dates not set"} />
        {rate ? <Tag icon="money" label={`${rate} a day`} /> : null}
        <Tag
          icon={role.bookerVerified ? "verified" : "warning"}
          label={role.bookerVerified ? "Verified booker" : "Booker not verified"}
        />
      </View>
    </Card>
  )
}

/**
 * The open-roles board (PRD §7.4): what verified bookers have chosen to show talent. Opens on the
 * talent's own categories and city; each chip turns one of those limits off.
 */
export default function OpenRolesScreen() {
  const { me } = useSession()
  const { color } = useTokens()
  const insets = useSafeAreaInsets()
  const isTalent = !!me?.modes.includes("talent")
  const [allCategories, setAllCategories] = useState(false)
  const [anywhere, setAnywhere] = useState(false)
  const list = useInfiniteQuery(
    trpcQuery.openRole.browse.infiniteQueryOptions(
      { categories: allCategories ? "all" : "mine", location: anywhere ? "anywhere" : "mine" },
      {
        enabled: isTalent,
        getNextPageParam: (page) => page.nextCursor,
        // Changing a filter keeps the old cards up until the new ones arrive.
        placeholderData: keepPreviousData,
      }
    )
  )
  // The tab stays mounted, so coming back (say, from changing city in Studio) must ask again.
  useFocusEffect(
    useCallback(() => {
      void queryClient.invalidateQueries(trpcQuery.openRole.pathFilter(), { cancelRefetch: false })
    }, [])
  )
  const pull = usePullToRefresh(list.refetch)

  if (!isTalent) {
    return (
      <Screen edges={["top"]} contentClassName="justify-center">
        <EmptyState
          icon="briefcase"
          title="Turn on talent mode"
          body="Open roles are for talent. Turn on talent mode in your studio to see them."
          actionLabel="Go to Studio"
          onAction={() => router.navigate("/studio")}
        />
      </Screen>
    )
  }

  const mine = list.data?.pages[0]?.mine
  const roles = list.data?.pages.flatMap((page) => page.roles) ?? []
  const limited = !!mine && ((!allCategories && mine.categories.length > 0) || (!anywhere && !!mine.city))
  const unset = mine
    ? [mine.categories.length === 0 ? "categories" : null, mine.city ? null : "city"].filter(Boolean).join(" and ")
    : ""

  return (
    <Screen edges={["top"]} contentClassName="gap-4 pt-3">
      <Text variant="title" accessibilityRole="header">
        Open roles
      </Text>
      {mine && (mine.categories.length > 0 || mine.city) ? (
        <View className="flex-row flex-wrap gap-2">
          {mine.categories.length > 0 ? (
            <Chip
              label={mine.categories.length === 1 ? mine.categories[0]! : "My categories"}
              selected={!allCategories}
              onPress={() => setAllCategories((value) => !value)}
              testID="open-roles-categories"
            />
          ) : null}
          {mine.city ? (
            <Chip
              label={mine.city}
              icon="location"
              selected={!anywhere}
              onPress={() => setAnywhere((value) => !value)}
              testID="open-roles-location"
            />
          ) : null}
        </View>
      ) : null}
      {!list.data && list.isError ? (
        <ErrorState
          message={errorMessage(list.error, "Could not load open roles.")}
          onRetry={() => void list.refetch()}
        />
      ) : (
        <SkeletonHandoff
          fill
          loading={!list.data}
          label="Loading open roles"
          skeleton={
            <View className="gap-3">
              <CardSkeleton />
              <CardSkeleton />
            </View>
          }
        >
          {list.data ? (
            <FlatList
              data={roles}
              keyExtractor={(role) => role.id}
              renderItem={({ item }) => <RoleCard role={item} />}
              contentContainerClassName="gap-3"
              // The bottom inset carries the tab bar's height: the last card must scroll clear of it.
              contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
              {...pull}
              onEndReached={() => {
                if (list.hasNextPage && !list.isFetching && !list.isFetchNextPageError) void list.fetchNextPage()
              }}
              ListHeaderComponent={
                unset || list.isRefetchError ? (
                  <View className="gap-3">
                    {unset ? (
                      <Text variant="footnote" tone="muted">
                        Add your {unset} in Studio to see the roles that fit you.
                      </Text>
                    ) : null}
                    {list.isRefetchError ? <InlineError message="Could not refresh open roles." /> : null}
                  </View>
                ) : null
              }
              ListFooterComponent={
                list.isFetchingNextPage ? (
                  <ActivityIndicator color={color.textMuted} />
                ) : list.isFetchNextPageError ? (
                  <InlineError message="Could not load more roles. Pull down to try again." />
                ) : null
              }
              ListEmptyComponent={
                limited ? (
                  <EmptyState
                    icon="briefcase"
                    title="No roles match right now"
                    body="Look beyond your own categories and city to see more."
                    actionLabel="Show all roles"
                    onAction={() => {
                      setAllCategories(true)
                      setAnywhere(true)
                    }}
                  />
                ) : (
                  <EmptyState
                    icon="briefcase"
                    title="No open roles yet"
                    body="When a booker publishes a role, it shows here."
                  />
                )
              }
            />
          ) : null}
        </SkeletonHandoff>
      )}
    </Screen>
  )
}
