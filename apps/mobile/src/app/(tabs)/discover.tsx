import { useQuery } from "@tanstack/react-query"
import { TRPCClientError } from "@trpc/client"
import {
  bookerProfileStateSchema,
  type DeckCard,
  type DeckQueuedCard,
  type TalentFilters,
} from "@workspace/schema"
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { Alert, Share, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { errorMessage, useSession } from "@/auth/session-provider"
import { EnableBooker, FinishBookerProfile } from "@/booker/booker-gate"
import { Logo } from "@/components/brand/logo"
import { Button } from "@/components/ui/button"
import { DropdownMenu, MenuButton, type MenuItem } from "@/components/ui/dropdown-menu"
import { VerificationSheet } from "@/booker/verification-sheet"
import { Screen } from "@/components/ui/screen"
import { Skeleton, SkeletonGroup, SkeletonHandoff } from "@/components/ui/skeleton"
import { ErrorState } from "@/components/ui/states"
import { DataSaverOffer } from "@/deck/data-saver-controls"
import { cardId } from "@/deck/deck-card"
import { DeckProgress, DeckTools, RoleChip } from "@/deck/deck-controls"
import { useDeckGoal } from "@/deck/deck-goal"
import { GoalSheet } from "@/deck/goal-sheet"
import { FilterPanel } from "@/deck/filter-panel"
import {
  SwipeDeck,
  type DeckDecision,
  type SwipeDeckHandle,
} from "@/deck/swipe-deck"
import { useDeckSession } from "@/deck/use-deck-session"
import { haptics } from "@/lib/haptics"
import { markDeckOpened } from "@/lib/measure"
import { trpcQuery } from "@/trpc/query-client"

const SITE_URL = (
  process.env.EXPO_PUBLIC_SITE_URL ?? "https://castly.app"
).replace(/\/$/, "")

const NO_FILTERS: TalentFilters = {}

/** The header's plus: shortcuts to things a booker starts. New ones go here. */
const quickActions: MenuItem[] = [
  {
    key: "create-project",
    label: "Create project",
    icon: "clapperboard",
    onPress: () => router.push("/new-project"),
  },
]

const HEADER_TOP = 12
const HEADER_ROW = 44

/**
 * The booker deck (M5): a ranked session from `deck.start`, served a page at a time by
 * `deck.next`. Opened from a role (`?roleId=&roleName=`), it casts for that role: right-swipes
 * land on the role's shortlist. Without one, they land on Saved talent.
 */
/** The deck before its first card: the real header row's sizes, then one card-sized frame. */
function DiscoverSkeleton() {
  const insets = useSafeAreaInsets()
  return (
    <View className="bg-bg flex-1" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <SkeletonGroup label="Loading talent" className="flex-1">
        <View style={{ paddingTop: 12, paddingHorizontal: 20, paddingBottom: 14, gap: 14 }}>
          <View className="flex-row items-center justify-between">
            <Skeleton className="h-10 w-10 rounded-pill" />
            <Logo variant="lockup" size={24} />
            <Skeleton className="h-10 w-10 rounded-pill" />
          </View>
          <Skeleton style={{ height: 3 }} className="w-full" />
        </View>
        <View style={{ flex: 1, marginHorizontal: 20, marginBottom: 12 }}>
          <Skeleton className="flex-1" />
        </View>
      </SkeletonGroup>
    </View>
  )
}

export default function DiscoverScreen() {
  const { me } = useSession()
  const params = useLocalSearchParams<{ roleId?: string; roleName?: string; projectName?: string }>()
  const roleId = params.roleId || null
  useEffect(() => markDeckOpened(), [])
  const isBooker = !!me?.modes.includes("booker")
  const profileQuery = useQuery(
    trpcQuery.booker.getProfile.queryOptions(undefined, {
      enabled: isBooker,
      select: bookerProfileStateSchema.parse,
    })
  )
  const hasProfile = !!profileQuery.data?.profile
  const profile = profileQuery.data?.profile ?? null
  const { refetch: refreshProfile } = profileQuery
  useFocusEffect(useCallback(() => {
    if (isBooker) void refreshProfile()
  }, [isBooker, refreshProfile]))
  // Filters belong to the role they were set for: opening another role's deck starts from its
  // own filters, not the last role's.
  const [filtersByRole, setFiltersByRole] = useState<Record<string, TalentFilters>>({})
  const filterKey = roleId ?? ""
  const filters = filtersByRole[filterKey] ?? NO_FILTERS
  const [filtersOpen, setFiltersOpen] = useState(false)
  const deck = useDeckSession(isBooker && hasProfile, roleId, filters)
  const deckRef = useRef<SwipeDeckHandle>(null)
  const [undoing, setUndoing] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const closeMenu = useCallback(() => setMenuOpen(false), [])
  // The tab bar stays live under an open menu, so leaving the tab closes it.
  useFocusEffect(useCallback(() => closeMenu, [closeMenu]))
  // Interests sent optimistically and not yet confirmed. Undo waits for them, so it never
  // rewinds past a card whose interest is still in flight.
  const [interestsInFlight, setInterestsInFlight] = useState(0)
  // The card most recently swiped away. A failed interest brings its card back only while it is
  // still the latest, so a rollback never replays cards decided after it.
  const lastDecided = useRef<string | null>(null)
  const [verificationOpen, setVerificationOpen] = useState(false)
  const insets = useSafeAreaInsets()
  // The card on top, for the progress line: where it sits in the queue.
  const [top, setTop] = useState<DeckQueuedCard | null>(null)
  const onTopChange = useCallback((card: DeckCard | null) => {
    setTop(card as DeckQueuedCard | null)
  }, [])

  const { swipe } = deck
  const interestPending = interestsInFlight > 0
  // The server enforces approval. The client only decides whether to let the card fly off at
  // once or keep it and open the verification sheet.
  const interestAllowed = profile?.verificationTier === "professional"
  const promptVerification = useCallback(() => {
    setVerificationOpen(true)
    void refreshProfile()
  }, [refreshProfile])
  const onDecision = useCallback(
    (decision: DeckDecision, card: DeckCard) => {
      const talentId = cardId(card)
      lastDecided.current = talentId
      if (decision === "interested") {
        // Optimistic: the card has already left. If the server refuses, put it back on top.
        setInterestsInFlight((n) => n + 1)
        swipe(card as DeckQueuedCard, "interest")
          .catch((error: unknown) => {
            const restored = lastDecided.current === talentId
            if (restored) {
              lastDecided.current = null
              deckRef.current?.stepBackTo(talentId)
            }
            if (error instanceof TRPCClientError && error.data?.verificationRequired === true) {
              promptVerification()
              return
            }
            haptics.error()
            Alert.alert(
              "Interest wasn't sent",
              errorMessage(
                error,
                restored
                  ? "Check your connection and try again."
                  : "Check your connection, then find them again in the deck."
              )
            )
          })
          .finally(() => setInterestsInFlight((n) => n - 1))
        return
      }
      swipe(card as DeckQueuedCard, decision).catch(
        (error: unknown) => {
          haptics.error()
          Alert.alert(
            "That swipe wasn't saved",
            errorMessage(
              error,
              "Check your connection, then undo and try again."
            )
          )
        }
      )
    },
    [swipe, promptVerification]
  )
  const onShare = useCallback((card: DeckCard) => {
    const { displayName, slug } = card.talent.profile
    void Share.share({
      message: `${displayName} on Castly: ${SITE_URL}/${slug}`,
    })
  }, [])

  async function undo() {
    if (undoing || interestPending) return
    setUndoing(true)
    try {
      const talentId = await deck.undo()
      lastDecided.current = null
      haptics.tap()
      deckRef.current?.stepBackTo(talentId)
    } catch (error) {
      haptics.error()
      Alert.alert(
        "Couldn't undo",
        errorMessage(error, "Try again in a moment.")
      )
    } finally {
      setUndoing(false)
    }
  }

  // The goal is set in Settings. A session opens with it; one already open follows a change.
  const goalPreference = useDeckGoal()
  const sessionGoal = deck.goal?.target
  const { setGoal } = deck
  useEffect(() => {
    if (sessionGoal === undefined || sessionGoal === goalPreference) return
    setGoal(goalPreference).catch(() => {
      // The line keeps the session's own goal; the next session opens with the new one.
    })
  }, [sessionGoal, goalPreference, setGoal])

  // The swipe that meets the goal is confirmed a moment later, when the booker may have opened
  // something else. The sheet waits until Discover is in front with nothing over it.
  const isFocused = useIsFocused()
  const { goalReached, dismissGoalReached } = deck
  const goalSheetOpen = !!goalReached && isFocused && !filtersOpen && !verificationOpen && !menuOpen
  // Once per goal, though the sheet can hide and come back.
  const celebrated = useRef<typeof goalReached>(null)
  useEffect(() => {
    if (!goalSheetOpen || celebrated.current === goalReached) return
    celebrated.current = goalReached
    haptics.success()
  }, [goalSheetOpen, goalReached])
  // Kept while the sheet slides away, so its text doesn't change on the way out.
  const [lastGoal, setLastGoal] = useState(goalReached)
  if (goalReached && goalReached !== lastGoal) setLastGoal(goalReached)

  function reviewShortlist() {
    if (!goalReached) return
    dismissGoalReached()
    router.push(
      { pathname: "/projects/shortlist/[shortlistId]", params: { shortlistId: goalReached.shortlistId } },
      // With its anchor, so Back leads to Projects even if that tab hasn't been opened yet.
      { withAnchor: true },
    )
  }

  if (!isBooker) {
    return (
      <EnableBooker body="Discover lets you swipe through talent picked for the work you do." />
    )
  }
  if (profileQuery.data && !hasProfile) {
    return (
      <FinishBookerProfile body="Tell us what kind of work you do so we know who to show you first." />
    )
  }
  const filterPanel = filtersOpen ? (
    <FilterPanel key={filterKey} initial={filters} roleId={roleId} onClose={() => setFiltersOpen(false)}
      onApply={(next) => {
        lastDecided.current = null
        setFiltersByRole((current) => ({ ...current, [filterKey]: next }))
        setFiltersOpen(false)
      }} />
  ) : null
  const loadError = profileQuery.error ?? deck.error
  if (!deck.cards && loadError) {
    return (
      <Screen edges={["top"]} contentClassName="justify-center">
        <ErrorState
          message={errorMessage(loadError, "Could not load talent")}
          onRetry={() => {
            void profileQuery.refetch()
            deck.restart()
          }}
        />
        {hasProfile ? (
          <Button label="Edit filters" variant="secondary" onPress={() => setFiltersOpen(true)} />
        ) : null}
        {filterPanel}
      </Screen>
    )
  }
  if (!deck.cards || !deck.goal) return <SkeletonHandoff loading fill skeleton={<DiscoverSkeleton />} />
  const goal = deck.goal

  const filterCount = Object.keys(filters).length
  // Shortlisted against the goal when there is one; otherwise cards seen against the queue.
  const progress =
    goal.target !== null
      ? { value: goal.shortlisted, max: goal.target, label: `${goal.shortlisted} of ${goal.target} shortlisted` }
      : top && deck.queued
        ? { value: top.position + 1, max: deck.queued, label: `Card ${top.position + 1} of ${deck.queued}` }
        : null
  const roleTitle = roleId
    ? [params.roleName || "a role", params.projectName].filter(Boolean).join(" · ")
    : null

  // Quick actions, the logo, then undo and filters; the progress line, the role when casting for one; then the
  // card, which carries the decision buttons at the end of its portfolio.
  return (
    <SkeletonHandoff loading={false} fill>
      <View className="flex-1">
      {/* Inside native tabs the bottom inset includes the tab bar, which floats over the screen on
          iOS 26: the card stops above it. */}
      <View className="bg-bg flex-1" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <View
          // Above the deck's cards, which carry their own zIndex, so a card swiped up passes under it.
          style={{ zIndex: 10, paddingTop: HEADER_TOP, paddingHorizontal: 20, paddingBottom: 14, gap: 14 }}
          className="bg-bg"
        >
          {/* Equal sides, so the logo is centred on the screen whatever the tools' width. */}
          <View className="flex-row items-center" style={{ height: HEADER_ROW }}>
            <View className="flex-1 items-start">
              <MenuButton
                open={menuOpen}
                onPress={() => setMenuOpen((open) => !open)}
                accessibilityLabel="Quick actions"
                testID="quick-actions"
              />
            </View>
            <Logo variant="lockup" size={24} />
            <View className="flex-1 items-end">
              <DeckTools
                canUndo={deck.canUndo}
                undosLeft={deck.undosLeft}
                filterCount={filterCount}
                disabled={undoing || interestPending}
                onUndo={() => void undo()}
                onFilters={() => setFiltersOpen(true)}
              />
            </View>
          </View>
          {progress ? <DeckProgress {...progress} /> : <View style={{ height: 3 }} />}
          {roleTitle ? (
            <RoleChip
              title={roleTitle}
              onClear={() => router.setParams({ roleId: "", roleName: "", projectName: "" })}
            />
          ) : null}
        </View>
        <DataSaverOffer />
        <View style={{ flex: 1, marginHorizontal: 20, marginBottom: 12 }}>
          <SwipeDeck
            key={deck.sessionId}
            ref={deckRef}
            cards={deck.cards}
            exhausted={deck.exhausted}
            loadMoreError={
              deck.loadMoreError
                ? errorMessage(deck.loadMoreError, "Could not load more talent")
                : null
            }
            onNearEnd={deck.loadMore}
            onDecision={onDecision}
            interestAllowed={interestAllowed}
            onInterestBlocked={promptVerification}
            onShare={onShare}
            onTopChange={onTopChange}
            onRestart={deck.restart}
            insets={{ top: 0, bottom: 0 }}
          />
        </View>
      </View>
        <DropdownMenu
          open={menuOpen}
          onClose={closeMenu}
          items={quickActions}
          top={insets.top + HEADER_TOP + HEADER_ROW + 8}
          left={20}
        />
        <VerificationSheet
          open={verificationOpen}
          onClose={() => setVerificationOpen(false)}
          profile={profile}
        />
        <GoalSheet
          open={goalSheetOpen}
          target={lastGoal?.target ?? 0}
          listName={roleId ? `the ${params.roleName || "role"} shortlist` : "Saved talent"}
          deckDone={top === null && deck.exhausted}
          onReview={reviewShortlist}
          onClose={dismissGoalReached}
        />
        {filterPanel}
      </View>
    </SkeletonHandoff>
  )
}
