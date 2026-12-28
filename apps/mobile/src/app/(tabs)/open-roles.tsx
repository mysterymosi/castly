import { keepPreviousData, useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query"
import { bookerCountLabel, type OpenRole, type RaiseAllowance, type WhosHiring } from "@workspace/schema"
import { router, useFocusEffect } from "expo-router"
import { useCallback, useState } from "react"
import { ActivityIndicator, Alert, FlatList, Pressable, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { useSession } from "@/auth/session-provider"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Chip, Tag } from "@/components/ui/chip"
import { Screen } from "@/components/ui/screen"
import { CardSkeleton, SkeletonHandoff } from "@/components/ui/skeleton"
import { EmptyState, ErrorState, InlineError } from "@/components/ui/states"
import { Text } from "@/components/ui/text"
import { usePullToRefresh } from "@/hooks/use-pull-to-refresh"
import { useTokens } from "@/hooks/use-tokens"
import { haptics } from "@/lib/haptics"
import { dateRange, Kicker, rateRange } from "@/projects/ui"
import { errorMessage } from "@/trpc/client"
import { queryClient, trpcQuery } from "@/trpc/query-client"

const BRIEF_LINES = 4

const dayFormat = new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", month: "short" })

function allowanceText({ cap, left, nextAt }: RaiseAllowance) {
  if (left > 0) return `You can raise a hand on ${left} more ${left === 1 ? "role" : "roles"} this week.`
  const next = nextAt ? ` You can raise another on ${dayFormat.format(new Date(nextAt))}.` : ""
  return `You've raised ${cap === 1 ? "your hand" : `all ${cap} hands`} for this week.${next}`
}

function RoleCard({
  role,
  canRaise,
  raising,
  onRaise,
}: {
  role: OpenRole
  /** False once the week's hands are used, or while another raise is on its way. */
  canRaise: boolean
  raising: boolean
  onRaise: () => void
}) {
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
      {role.hand === "other_category" ? (
        <Text variant="footnote" tone="muted">
          To raise a hand, add {role.categoryName} to your categories in Studio.
        </Text>
      ) : role.hand === "raised" ? (
        <Button label="Hand raised" icon="check" size="md" variant="secondary" disabled />
      ) : (
        <Button
          label="Raise a hand"
          accessibilityLabel={`Raise a hand for ${role.name}`}
          icon="hand"
          size="md"
          loading={raising}
          disabled={!canRaise}
          onPress={onRaise}
          testID={`raise-hand-${role.id}`}
        />
      )}
    </Card>
  )
}

/** Proof of demand (PRD §7.4). Facts to read, not links: a talent can't contact a booker from here. */
function WhosHiringPanel({ verticals }: WhosHiring) {
  return (
    <View className="gap-2 pb-1">
      <View className="gap-1">
        <Text variant="title-sm" accessibilityRole="header">
          Who&apos;s hiring
        </Text>
        <Text variant="footnote" tone="muted">
          Verified bookers who looked at talent this week.
        </Text>
      </View>
      <View className="flex-row flex-wrap gap-2">
        {verticals.map(({ vertical, active }) => (
          <Tag key={vertical} label={bookerCountLabel(vertical, active)} />
        ))}
      </View>
    </View>
  )
}

/**
 * The open-roles board (PRD §7.4): what verified bookers have chosen to show talent. Opens on the
 * talent's own categories and city; each chip turns one of those limits off. Raising a hand is one
 * tap with no message: it lifts the talent in that role's deck.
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
  // An extra: if it fails, the board simply shows without it.
  const hiring = useQuery(trpcQuery.openRole.whosHiring.queryOptions(undefined, { enabled: isTalent }))
  const raise = useMutation(
    trpcQuery.openRole.raiseHand.mutationOptions({
      // Awaited, so the button stays busy until the card itself says the hand is raised.
      onSuccess: () => queryClient.invalidateQueries(trpcQuery.openRole.pathFilter()),
    })
  )

  async function raiseHand(roleId: string) {
    try {
      await raise.mutateAsync({ roleId })
      haptics.success()
    } catch (caught) {
      haptics.error()
      Alert.alert("Couldn't raise your hand", errorMessage(caught, "Try again in a moment."))
      // The role may have closed, or the week's hands been used on another device.
      void queryClient.invalidateQueries(trpcQuery.openRole.pathFilter())
    }
  }

  // The tab stays mounted, so coming back (say, from changing city in Studio) must ask again.
  useFocusEffect(
    useCallback(() => {
      void queryClient.invalidateQueries(trpcQuery.openRole.pathFilter(), { cancelRefetch: false })
    }, [])
  )
  const { refetch: refetchRoles } = list
  const { refetch: refetchHiring } = hiring
  const pull = usePullToRefresh(
    useCallback(() => Promise.all([refetchRoles(), refetchHiring()]), [refetchRoles, refetchHiring])
  )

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
  const raises = list.data?.pages[0]?.raises
  const verticals = hiring.data?.verticals ?? []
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
              renderItem={({ item }) => (
                <RoleCard
                  role={item}
                  canRaise={!raise.isPending && (raises?.left ?? 0) > 0}
                  raising={raise.isPending && raise.variables.roleId === item.id}
                  onRaise={() => void raiseHand(item.id)}
                />
              )}
              contentContainerClassName="gap-3"
              // The bottom inset carries the tab bar's height: the last card must scroll clear of it.
              contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
              {...pull}
              onEndReached={() => {
                if (list.hasNextPage && !list.isFetching && !list.isFetchNextPageError) void list.fetchNextPage()
              }}
              ListHeaderComponent={
                unset || list.isRefetchError || verticals.length > 0 || (raises && roles.length > 0) ? (
                  <View className="gap-3">
                    {verticals.length > 0 ? <WhosHiringPanel verticals={verticals} /> : null}
                    {raises && roles.length > 0 ? (
                      <Text variant="footnote" tone="muted">
                        {allowanceText(raises)}
                      </Text>
                    ) : null}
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
