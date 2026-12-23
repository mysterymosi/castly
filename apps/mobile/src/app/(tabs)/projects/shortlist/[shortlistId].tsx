import { useMutation, useQuery } from "@tanstack/react-query"
import { shortlistDetailSchema, type ShortlistEntry } from "@workspace/schema"
import { fontFamily, palette, shadow } from "@workspace/ui-tokens"
import { Image } from "expo-image"
import { router, useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { Alert, Pressable, Text as RNText, ScrollView, View, useWindowDimensions } from "react-native"
import { LinearTransition } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { errorMessage } from "@/auth/session-provider"
import { cacheShortlistDetail } from "@/booker/shortlist-cache"
import { AnimatedView } from "@/components/ui/animated"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/ui/icon-button"
import { PressableScale } from "@/components/ui/pressable-scale"
import { Skeleton, SkeletonHandoff, SkeletonLine } from "@/components/ui/skeleton"
import { EmptyState, ErrorState, InlineError } from "@/components/ui/states"
import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"
import { cardPhoto, Face, Kicker, plural, useLightStatusBar } from "@/projects/ui"
import { DarkScope } from "@/theme/dark-scope"
import { trpcQuery } from "@/trpc/query-client"

/** The compare view takes two to four talents (PRD §7.2.2). */
const COMPARE_MIN = 2
const COMPARE_MAX = 4
const CARD_HEIGHT = 232

const idOf = (entry: ShortlistEntry) => entry.card.talent.profile.userId

/** Over each photo: a touch of Projector at the top for the number, then the foot for the name. */
const cardScrim = {
  experimental_backgroundImage:
    "linear-gradient(180deg, rgba(13, 13, 15, 0.35) 0%, rgba(13, 13, 15, 0) 28%, rgba(13, 13, 15, 0) 50%, rgba(13, 13, 15, 0.9) 100%)",
} as const

function entryMeta(entry: ShortlistEntry) {
  const { card } = entry
  const credits = card.decision.creditCount
  return [card.talent.profile.cityName, credits > 0 ? plural(credits, "credit") : null].filter(Boolean).join(" · ")
}

function entryLabel(entry: ShortlistEntry) {
  return [entry.card.talent.profile.displayName, entryMeta(entry), entry.note ? `Note: ${entry.note}` : ""]
    .filter(Boolean)
    .join(", ")
}

/**
 * One talent, as a photo card: its place on the list, a check to pick it for comparing, and the
 * name, city, credits and the booker's note at the foot. Picked cards wear a Celluloid ring.
 */
function TalentCard({
  entry,
  index,
  width,
  selected,
  selectable,
  onToggle,
  testID,
}: {
  entry: ShortlistEntry
  index: number
  width: number
  selected: boolean
  selectable: boolean
  onToggle: () => void
  testID?: string
}) {
  const uri = cardPhoto(entry.card)
  return (
    <PressableScale
      haptic="selection"
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected, disabled: !selectable }}
      accessibilityLabel={entryLabel(entry)}
      accessibilityHint="Select to compare"
      disabled={!selectable}
      onPress={onToggle}
      testID={testID}
      className="bg-surface overflow-hidden"
      style={{ width, height: CARD_HEIGHT, borderRadius: 14, opacity: selectable ? 1 : 0.5 }}
    >
      {uri ? (
        <Image source={{ uri }} style={{ width, height: CARD_HEIGHT }} contentFit="cover" />
      ) : (
        <View className="flex-1 items-center justify-center">
          <Icon name="person" size={36} tone="textMuted" />
        </View>
      )}
      <View
        pointerEvents="none"
        style={[
          { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 14 },
          cardScrim,
          selected ? { borderWidth: 3, borderColor: palette.celluloid } : null,
        ]}
      />
      <View pointerEvents="none" style={{ position: "absolute", top: 10, left: 12 }}>
        <Kicker size={12} color={palette.celluloid}>
          {String(index + 1).padStart(2, "0")}
        </Kicker>
      </View>
      <View
        pointerEvents="none"
        className="items-center justify-center rounded-pill"
        style={[
          { position: "absolute", top: 8, right: 8, width: 28, height: 28 },
          selected
            ? { backgroundColor: palette.celluloid }
            : { borderWidth: 2, borderColor: "rgba(242,241,238,0.8)", backgroundColor: "rgba(13,13,15,0.25)" },
        ]}
      >
        {selected ? <Icon name="check" size={15} color={palette.projector} weight="bold" /> : null}
      </View>
      <View pointerEvents="none" style={{ position: "absolute", left: 12, right: 12, bottom: 12, gap: 3 }}>
        <RNText
          numberOfLines={2}
          maxFontSizeMultiplier={1.2}
          style={{ fontFamily: fontFamily.bodySemibold, fontSize: 19, lineHeight: 21, letterSpacing: -0.3, color: palette.celluloid }}
        >
          {entry.card.talent.profile.displayName}
        </RNText>
        {entryMeta(entry) ? (
          <Kicker size={9} tracking={0.8} color={palette.celluloidSoft}>
            {entryMeta(entry)}
          </Kicker>
        ) : null}
        {entry.note ? (
          <View className="flex-row items-center" style={{ gap: 4 }}>
            <Icon name="note" size={12} color={palette.celluloidDim} />
            <RNText
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
              style={{ flex: 1, fontFamily: fontFamily.body, fontSize: 12, lineHeight: 15, color: palette.celluloidDim }}
            >
              {entry.note}
            </RNText>
          </View>
        ) : null}
      </View>
    </PressableScale>
  )
}

/** Edit mode: tap the talent to write a note; move them up or down, or take them off the list. */
function EditRow({
  entry,
  first,
  last,
  disabled,
  onNote,
  onMove,
  onRemove,
  testID,
}: {
  entry: ShortlistEntry
  first: boolean
  last: boolean
  disabled: boolean
  onNote: () => void
  onMove: (direction: -1 | 1) => void
  onRemove: () => void
  testID?: string
}) {
  const { color } = useTokens()
  const name = entry.card.talent.profile.displayName
  return (
    <AnimatedView
      layout={LinearTransition.duration(220)}
      className="bg-surface border-border flex-row items-center gap-1 rounded-lg border py-2 pl-3 pr-1"
    >
      <View className="flex-1">
        <PressableScale
          haptic="selection"
          accessibilityRole="button"
          accessibilityLabel={entryLabel(entry)}
          accessibilityHint={entry.note ? "Edit note" : "Add a note"}
          disabled={disabled}
          onPress={onNote}
          testID={testID}
          className="flex-row items-center gap-3 py-1"
        >
          <Face uri={cardPhoto(entry.card)} size={44} ring={color.surface} />
          <View className="flex-1 gap-0.5">
            <Text variant="body-strong" numberOfLines={1}>
              {name}
            </Text>
            <Text variant="footnote" tone="muted" numberOfLines={1}>
              {entry.note ? `“${entry.note}”` : "Add a note"}
            </Text>
          </View>
        </PressableScale>
      </View>
      <IconButton icon="chevron-up" variant="ghost" size={40} accessibilityLabel={`Move ${name} up`} disabled={disabled || first} onPress={() => onMove(-1)} />
      <IconButton icon="chevron-down" variant="ghost" size={40} accessibilityLabel={`Move ${name} down`} disabled={disabled || last} onPress={() => onMove(1)} />
      <IconButton icon="close" variant="ghost" size={40} accessibilityLabel={`Remove ${name}`} disabled={disabled} onPress={onRemove} />
    </AnimatedView>
  )
}

/**
 * The bar that floats over the grid: the picked faces, how many of the four, and Compare. Light
 * on the dark screen, as designed.
 */
function CompareBar({
  picked,
  onCompare,
}: {
  picked: ShortlistEntry[]
  onCompare: () => void
}) {
  const ready = picked.length >= COMPARE_MIN
  return (
    <View
      className="flex-row items-center rounded-pill"
      style={{
        gap: 12,
        paddingVertical: 8,
        paddingRight: 8,
        paddingLeft: picked.length > 0 ? 12 : 18,
        backgroundColor: palette.celluloid,
        boxShadow: "0px 12px 32px rgba(0, 0, 0, 0.45)",
      }}
    >
      {picked.length > 0 ? (
        <View className="flex-row" importantForAccessibility="no-hide-descendants">
          {picked.slice(0, 3).map((entry, i) => (
            <View key={idOf(entry)} style={{ marginLeft: i === 0 ? 0 : -9 }}>
              <Face uri={cardPhoto(entry.card)} size={28} ring={palette.celluloid} />
            </View>
          ))}
        </View>
      ) : null}
      <RNText
        maxFontSizeMultiplier={1.3}
        style={{ flex: 1, fontFamily: fontFamily.body, fontSize: 14, lineHeight: 18, color: palette.projector }}
      >
        {picked.length === 0 ? (
          `Pick ${COMPARE_MIN}–${COMPARE_MAX} to compare`
        ) : (
          <>
            <RNText style={{ fontFamily: fontFamily.bodySemibold }}>
              {picked.length} of {COMPARE_MAX}
            </RNText>{" "}
            selected
          </>
        )}
      </RNText>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !ready }}
        disabled={!ready}
        onPress={onCompare}
        className="items-center justify-center rounded-pill active:opacity-80"
        style={{ height: 44, paddingHorizontal: 20, backgroundColor: palette.projector, opacity: ready ? 1 : 0.35 }}
      >
        <RNText style={{ fontFamily: fontFamily.bodySemibold, fontSize: 16, lineHeight: 20, color: palette.celluloid }}>
          Compare
        </RNText>
      </Pressable>
    </View>
  )
}

function ShortlistSkeleton({ cardWidth }: { cardWidth: number }) {
  return (
    <>
      <View style={{ paddingTop: 10, paddingHorizontal: 20, paddingBottom: 14, gap: 6 }}>
        <SkeletonLine lineHeight={13} width="42%" />
        <SkeletonLine lineHeight={35} width="64%" />
      </View>
      <View className="flex-row flex-wrap px-4" style={{ gap: 10 }}>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} style={{ width: cardWidth, height: CARD_HEIGHT, borderRadius: 14 }} />
        ))}
      </View>
    </>
  )
}

/**
 * One shortlist's talents, on Projector like the deck. Pick two to four to compare them side by
 * side; Edit adds notes, reorders, or removes.
 */
export default function ShortlistScreen() {
  useLightStatusBar()
  const { shortlistId } = useLocalSearchParams<{ shortlistId: string }>()
  const insets = useSafeAreaInsets()
  const { width: screenWidth } = useWindowDimensions()
  const detailQuery = useQuery(
    trpcQuery.shortlist.get.queryOptions({ shortlistId }, { select: shortlistDetailSchema.parse }),
  )
  const [selected, setSelected] = useState<string[]>([])
  const [editing, setEditing] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const reorder = useMutation(trpcQuery.shortlist.reorder.mutationOptions({ onSuccess: cacheShortlistDetail }))
  const remove = useMutation(trpcQuery.shortlist.remove.mutationOptions({ onSuccess: cacheShortlistDetail }))
  const busy = reorder.isPending || remove.isPending

  const entries = detailQuery.data?.entries ?? []
  const cardWidth = (screenWidth - 32 - 10) / 2
  const header = (
    <View className="flex-row items-center justify-between" style={{ paddingTop: insets.top + 6, paddingHorizontal: 16 }}>
      <IconButton icon="chevron-left" accessibilityLabel="Back" onPress={() => router.back()} />
      {entries.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setEditing((on) => !on)
            setEditError(null)
          }}
          testID="shortlist-edit"
          className="min-h-touch justify-center px-1 active:opacity-60"
        >
          <Text variant="body-strong" style={{ fontSize: 15 }}>
            {editing ? "Done" : "Edit"}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )

  if (!detailQuery.data) {
    return (
      <DarkScope className="bg-bg flex-1">
        {header}
        {detailQuery.error ? (
          <View className="flex-1 justify-center px-5">
            <ErrorState
              message={errorMessage(detailQuery.error, "Could not load this shortlist")}
              onRetry={() => void detailQuery.refetch()}
            />
          </View>
        ) : (
          <SkeletonHandoff
            loading
            fill
            label="Loading shortlist"
            skeleton={<ShortlistSkeleton cardWidth={cardWidth} />}
          />
        )}
      </DarkScope>
    )
  }
  const { shortlist } = detailQuery.data
  // A talent removed here or by an undo elsewhere drops out of the selection.
  const picked = selected
    .map((id) => entries.find((e) => idOf(e) === id))
    .filter((e): e is ShortlistEntry => !!e)

  const toggle = (talentId: string) =>
    setSelected((current) =>
      current.includes(talentId) ? current.filter((id) => id !== talentId) : [...current, talentId],
    )

  async function edit(action: () => Promise<unknown>, fallback: string) {
    setEditError(null)
    try {
      await action()
    } catch (caught) {
      setEditError(errorMessage(caught, fallback))
    }
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction
    if (busy || target < 0 || target >= entries.length) return
    const next = entries.map(idOf)
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item!)
    void edit(() => reorder.mutateAsync({ shortlistId, talentIds: next }), "Could not reorder")
  }

  function confirmRemove(entry: ShortlistEntry) {
    const name = entry.card.talent.profile.displayName
    Alert.alert(`Remove ${name}?`, `${name} comes off ${shortlist.name}.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () =>
          void edit(() => remove.mutateAsync({ shortlistId, talentId: idOf(entry) }), "Could not remove"),
      },
    ])
  }

  const showBar = !editing && entries.length >= COMPARE_MIN
  const kicker = [shortlist.projectName, `${entries.length} shortlisted`].filter(Boolean).join(" · ")

  return (
    <DarkScope className="bg-bg flex-1">
      {header}
      <SkeletonHandoff loading={false} fill>
        <ScrollView
          contentInsetAdjustmentBehavior="never"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: insets.bottom + (showBar ? 96 : 24) }}
        >
          <View style={{ paddingTop: 10, paddingHorizontal: 20, paddingBottom: 14, gap: 6 }}>
            <Kicker tracking={1.2}>{kicker}</Kicker>
            {/* Design: 600 32px / 1.08, tracked -0.8. */}
            <RNText
              accessibilityRole="header"
              maxFontSizeMultiplier={1.2}
              className="text-text"
              style={{ fontFamily: fontFamily.bodySemibold, fontSize: 32, lineHeight: 35, letterSpacing: -0.8 }}
            >
              {shortlist.name}
            </RNText>
          </View>
          {editError ? <InlineError message={editError} className="mx-4 mb-3" /> : null}
          {entries.length === 0 ? (
            <View className="px-5 pt-8">
              <EmptyState
                icon="bookmark"
                title="Nobody here yet"
                body={
                  shortlist.roleId
                    ? "Swipe right on talent while casting this role and they'll appear here."
                    : "Talent you save for later, or swipe right on without a role, appears here."
                }
                actionLabel={shortlist.roleId ? "Find talent" : undefined}
                onAction={
                  shortlist.roleId
                    ? () =>
                        router.navigate({
                          pathname: "/discover",
                          params: { roleId: shortlist.roleId!, roleName: shortlist.name, projectName: shortlist.projectName ?? "" },
                        })
                    : undefined
                }
              />
            </View>
          ) : editing ? (
            <View className="gap-2 px-4">
              {entries.map((entry, index) => (
                <EditRow
                  key={idOf(entry)}
                  testID={`shortlist-entry-${index}`}
                  entry={entry}
                  first={index === 0}
                  last={index === entries.length - 1}
                  disabled={busy}
                  onNote={() =>
                    router.push({
                      pathname: "/projects/note",
                      params: {
                        shortlistId,
                        talentId: idOf(entry),
                        name: entry.card.talent.profile.displayName,
                        note: entry.note ?? "",
                      },
                    })
                  }
                  onMove={(direction) => move(index, direction)}
                  onRemove={() => confirmRemove(entry)}
                />
              ))}
            </View>
          ) : (
            <View className="flex-row flex-wrap px-4" style={{ gap: 10 }}>
              {entries.map((entry, index) => {
                const isPicked = selected.includes(idOf(entry))
                return (
                  <TalentCard
                    key={idOf(entry)}
                    testID={`shortlist-entry-${index}`}
                    entry={entry}
                    index={index}
                    width={cardWidth}
                    selected={isPicked}
                    selectable={isPicked || picked.length < COMPARE_MAX}
                    onToggle={() => toggle(idOf(entry))}
                  />
                )
              })}
            </View>
          )}
        </ScrollView>
      </SkeletonHandoff>
      {showBar ? (
        <View style={{ position: "absolute", left: 16, right: 16, bottom: insets.bottom + 12, boxShadow: shadow.raised }}>
          <CompareBar
            picked={picked}
            onCompare={() =>
              router.push({
                pathname: "/projects/compare",
                params: { shortlistId, talentIds: picked.map(idOf).join(",") },
              })
            }
          />
        </View>
      ) : null}
    </DarkScope>
  )
}
