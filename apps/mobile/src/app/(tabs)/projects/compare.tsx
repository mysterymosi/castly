import { useQuery } from "@tanstack/react-query"
import {
  projectDetailSchema,
  shortlistCompareSchema,
  shortlistDetailSchema,
  type DeckCard,
} from "@workspace/schema"
import { fontFamily } from "@workspace/ui-tokens"
import { Image } from "expo-image"
import { router, useLocalSearchParams } from "expo-router"
import type { ReactNode } from "react"
import { Text as RNText, ScrollView, View, useWindowDimensions } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { errorMessage } from "@/auth/session-provider"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/ui/icon-button"
import { Skeleton, SkeletonHandoff, SkeletonLine } from "@/components/ui/skeleton"
import { ErrorState } from "@/components/ui/states"
import { cn } from "@/lib/cn"
import { cardPhoto, Kicker, nairaCompact, useLightStatusBar } from "@/projects/ui"
import { DarkScope } from "@/theme/dark-scope"
import { trpcQuery } from "@/trpc/query-client"

const NONE = "—"
const GUTTER = 16
const LABEL_SHARE = 0.22
/** Three talents fit across a phone; a fourth scrolls in sideways. */
const COLUMNS_IN_VIEW = 3

/**
 * Role requirements name languages by taxonomy slug ("yoruba", "nigerian-pidgin") while cards carry
 * display names; both reduce to the same key.
 */
const languageKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
const titleCase = (slug: string) => slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ")

function plays(card: DeckCard) {
  const range = card.decision.ageRange
  if (!range || (range.min === null && range.max === null)) return null
  if (range.min !== null && range.max !== null) return range.min === range.max ? `${range.min}` : `${range.min}–${range.max}`
  return `${range.min ?? range.max}`
}

/** "₦150–250k", "On request", or nothing at all when the talent keeps rates private. */
function dayRate(card: DeckCard): { text: string; known: boolean } {
  const day = card.talent.rates?.find((r) => r.kind === "day")
  if (!day) return { text: card.talent.profile.rateVisibility === "public" ? NONE : "On request", known: false }
  const ends = [day.amountMin, day.amountMax].filter((n): n is number => n !== null)
  if (ends.length === 0) return { text: "On request", known: false }
  if (day.currency !== "NGN") {
    const money = new Intl.NumberFormat("en-NG", { style: "currency", currency: day.currency, maximumFractionDigits: 0 })
    return { text: ends.map((n) => money.format(n)).join("–"), known: true }
  }
  if (ends.length === 1 || ends[0] === ends[1]) return { text: nairaCompact(ends[0]!), known: true }
  // Same unit at both ends reads "₦150–250k"; mixed units keep both ("₦800k–1.2m").
  const [low, high] = [nairaCompact(ends[0]!), nairaCompact(ends[1]!)]
  const unit = high.slice(-1)
  const sameUnit = /[km]$/.test(unit) && low.endsWith(unit)
  return { text: `${sameUnit ? low.slice(0, -1) : low}–${high.slice(1)}`, known: true }
}

function Value({ children, italic, strong, muted }: { children: ReactNode; italic?: boolean; strong?: boolean; muted?: boolean }) {
  return (
    <RNText
      maxFontSizeMultiplier={1.4}
      className={muted ? "text-textMuted" : "text-text"}
      style={{
        fontFamily: italic ? fontFamily.bodyItalic : strong ? fontFamily.bodySemibold : fontFamily.body,
        fontSize: 13,
        lineHeight: 17.5,
      }}
    >
      {children}
    </RNText>
  )
}

function LanguageChip({ name, asked }: { name: string; asked: boolean }) {
  return (
    <View className={cn("rounded-pill border px-2 py-[3px]", asked ? "bg-inverse border-inverse" : "border-border")}>
      <RNText
        maxFontSizeMultiplier={1.3}
        className={asked ? "text-onInverse" : "text-text"}
        style={{ fontFamily: fontFamily.bodyMedium, fontSize: 12, lineHeight: 15 }}
      >
        {name}
      </RNText>
    </View>
  )
}

type Row = { label: string; describe: (card: DeckCard) => string; render: (card: DeckCard) => ReactNode }

/**
 * The rows, in the canvas's order: languages (the brief's own filled), where they're based,
 * credits, the signature credit, then each visible attribute any of them shows, skills and the
 * day rate. Every value is what this booker may see: cards come serialized for them.
 */
function rows(cards: DeckCard[], asked: Set<string>): Row[] {
  const names = (items: { name: string }[]) => (items.length ? items.map((i) => i.name).join(", ") : NONE)
  const attributeLabels = [
    ...new Set(cards.flatMap((c) => c.talent.content.attributes.map((a) => a.label))),
  ].filter((label) => !/playing age/i.test(label)) // already under each name
  const attribute = (card: DeckCard, label: string) =>
    card.talent.content.attributes.find((a) => a.label === label)?.value ?? NONE

  return [
    {
      label: "Languages",
      describe: (c) => names(c.talent.content.languages),
      render: (c) =>
        c.talent.content.languages.length ? (
          <View className="flex-row flex-wrap" style={{ gap: 4 }}>
            {c.talent.content.languages.map((l) => (
              <LanguageChip key={l.name} name={l.name} asked={asked.has(languageKey(l.name))} />
            ))}
          </View>
        ) : (
          <Value muted>{NONE}</Value>
        ),
    },
    {
      label: "Based in",
      describe: (c) => c.talent.profile.cityName ?? NONE,
      render: (c) => <Value>{c.talent.profile.cityName ?? NONE}</Value>,
    },
    {
      label: "Credits",
      describe: (c) => String(c.decision.creditCount),
      render: (c) => (
        <RNText
          maxFontSizeMultiplier={1.2}
          className="text-text"
          style={{ fontFamily: fontFamily.bodySemibold, fontSize: 22, lineHeight: 26, fontVariant: ["tabular-nums"] }}
        >
          {c.decision.creditCount}
        </RNText>
      ),
    },
    {
      label: "Signature",
      describe: (c) => c.decision.signatureCredit?.title ?? NONE,
      render: (c) =>
        c.decision.signatureCredit ? <Value italic>{c.decision.signatureCredit.title}</Value> : <Value muted>{NONE}</Value>,
    },
    ...attributeLabels.map((label) => ({
      label,
      describe: (c: DeckCard) => attribute(c, label),
      render: (c: DeckCard) => <Value>{attribute(c, label)}</Value>,
    })),
    {
      label: "Skills",
      describe: (c) => names(c.talent.content.skills),
      render: (c) => <Value>{names(c.talent.content.skills)}</Value>,
    },
    {
      label: "Day rate",
      describe: (c) => dayRate(c).text,
      render: (c) => {
        const rate = dayRate(c)
        return rate.known ? <Value strong>{rate.text}</Value> : <Value muted>{rate.text}</Value>
      },
    },
  ]
}

/** What the brief asks for, as display names and as match keys. */
function useAskedLanguages(shortlistId: string) {
  const shortlistQuery = useQuery(
    trpcQuery.shortlist.get.queryOptions({ shortlistId }, { select: shortlistDetailSchema.parse, staleTime: 60_000 }),
  )
  const shortlist = shortlistQuery.data?.shortlist
  const projectQuery = useQuery(
    trpcQuery.project.get.queryOptions(
      { projectId: shortlist?.projectId ?? "" },
      { enabled: !!shortlist?.projectId, select: projectDetailSchema.parse, staleTime: 60_000 },
    ),
  )
  const role = projectQuery.data?.roles.find((r) => r.id === shortlist?.roleId)
  const requirement = role?.requirements.languages
  const slugs = requirement && "anyOf" in requirement ? requirement.anyOf : []
  return {
    title: role?.name ?? shortlist?.name ?? null,
    askedNames: slugs.map(titleCase),
    asked: new Set(slugs.map(languageKey)),
  }
}

/** The table before it loads: label column, then a photo and name per talent, then the rows. */
function CompareSkeleton() {
  const columns = Array.from({ length: COLUMNS_IN_VIEW }, (_, i) => i)
  return (
    <View style={{ paddingTop: 10, paddingHorizontal: GUTTER }}>
      <View className="border-border flex-row border-b" style={{ paddingBottom: 12 }}>
        <View style={{ width: `${LABEL_SHARE * 100}%` }} />
        {columns.map((i) => (
          <View key={i} style={{ flex: 1, paddingHorizontal: 3, gap: 8 }}>
            <Skeleton style={{ height: 124, borderRadius: 10 }} />
            <SkeletonLine lineHeight={16} width="80%" />
          </View>
        ))}
      </View>
      {[0, 1, 2, 3, 4].map((row) => (
        <View key={row} className="border-border flex-row items-center border-b" style={{ paddingVertical: 10 }}>
          <View style={{ width: `${LABEL_SHARE * 100}%` }}>
            <SkeletonLine lineHeight={20} width="60%" />
          </View>
          {columns.map((i) => (
            <View key={i} style={{ flex: 1, paddingHorizontal: 3 }}>
              <SkeletonLine lineHeight={20} width="70%" />
            </View>
          ))}
        </View>
      ))}
    </View>
  )
}

/** Shortlisted talents side by side on what decides a role (PRD §7.2.2; canvas "Compare"). */
export default function CompareScreen() {
  useLightStatusBar()
  const insets = useSafeAreaInsets()
  const { width: screenWidth } = useWindowDimensions()
  const params = useLocalSearchParams<{ shortlistId: string; talentIds: string }>()
  const talentIds = (params.talentIds ?? "").split(",").filter(Boolean)
  const compareQuery = useQuery(
    trpcQuery.shortlist.compare.queryOptions(
      { shortlistId: params.shortlistId, talentIds },
      { select: shortlistCompareSchema.parse },
    ),
  )
  const { title, askedNames, asked } = useAskedLanguages(params.shortlistId)
  const subtitle = [title, askedNames.length ? `Brief asks for ${askedNames.join(" or ")}` : null]
    .filter(Boolean)
    .join(" · ")

  const header = (
    <View className="flex-row items-center" style={{ paddingTop: insets.top + 6, paddingHorizontal: GUTTER, paddingBottom: 6, gap: 12 }}>
      <IconButton icon="chevron-left" accessibilityLabel="Back to shortlist" onPress={() => router.back()} />
      <View className="flex-1" style={{ gap: 2 }}>
        <RNText
          accessibilityRole="header"
          maxFontSizeMultiplier={1.3}
          className="text-text"
          style={{ fontFamily: fontFamily.bodySemibold, fontSize: 20, lineHeight: 24, letterSpacing: -0.3 }}
        >
          Compare
        </RNText>
        {subtitle ? (
          <Kicker size={9} tracking={0.8}>
            {subtitle}
          </Kicker>
        ) : null}
      </View>
    </View>
  )

  if (!compareQuery.data) {
    return (
      <DarkScope className="bg-bg flex-1">
        {header}
        {compareQuery.error ? (
          <View className="flex-1 justify-center px-5">
            <ErrorState
              message={errorMessage(compareQuery.error, "Could not compare these talents")}
              onRetry={() => void compareQuery.refetch()}
            />
          </View>
        ) : (
          <SkeletonHandoff loading fill label="Comparing" skeleton={<CompareSkeleton />} />
        )}
      </DarkScope>
    )
  }

  const cards = compareQuery.data.talents
  const tableWidth = screenWidth - GUTTER * 2
  const labelWidth = Math.round(tableWidth * LABEL_SHARE)
  const columnWidth = (tableWidth - labelWidth) / Math.min(cards.length, COLUMNS_IN_VIEW)
  const hasPlays = cards.some((c) => plays(c) !== null)
  const cell = { width: columnWidth, paddingHorizontal: 3 }

  return (
    <DarkScope className="bg-bg flex-1">
      {header}
      <SkeletonHandoff loading={false} fill>
        <ScrollView
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={{ paddingTop: 10, paddingBottom: insets.bottom + 24 }}
        >
          <ScrollView
            horizontal
            scrollEnabled={cards.length > COLUMNS_IN_VIEW}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: GUTTER }}
          >
            <View>
              <View className="border-border flex-row border-b" style={{ paddingBottom: 12 }}>
                <View style={{ width: labelWidth, justifyContent: "flex-end" }}>
                  {hasPlays ? (
                    <Kicker size={9} tracking={1}>
                      Plays
                    </Kicker>
                  ) : null}
                </View>
                {cards.map((card) => {
                  const uri = cardPhoto(card)
                  const age = plays(card)
                  return (
                    <View
                      key={card.talent.profile.userId}
                      style={[cell, { gap: 8 }]}
                      accessible
                      accessibilityLabel={[card.talent.profile.displayName, age ? `plays ${age}` : null].filter(Boolean).join(", ")}
                    >
                      <View className="bg-surfaceMuted overflow-hidden" style={{ height: 124, borderRadius: 10 }}>
                        {uri ? (
                          <Image source={{ uri }} style={{ flex: 1 }} contentFit="cover" />
                        ) : (
                          <View className="flex-1 items-center justify-center">
                            <Icon name="person" size={28} tone="textMuted" />
                          </View>
                        )}
                      </View>
                      <RNText
                        numberOfLines={2}
                        maxFontSizeMultiplier={1.3}
                        className="text-text"
                        style={{ fontFamily: fontFamily.bodySemibold, fontSize: 14, lineHeight: 16 }}
                      >
                        {card.talent.profile.displayName}
                      </RNText>
                      {age ? (
                        <Kicker size={10} tracking={0.8}>
                          {age}
                        </Kicker>
                      ) : null}
                    </View>
                  )
                })}
              </View>
              {rows(cards, asked).map((row, i, all) => (
                <View
                  key={row.label}
                  className={cn("flex-row", i < all.length - 1 && "border-border border-b")}
                  accessible
                  accessibilityLabel={`${row.label}: ${cards
                    .map((c) => `${c.talent.profile.displayName}, ${row.describe(c)}`)
                    .join("; ")}`}
                >
                  <View style={{ width: labelWidth, paddingTop: 12, paddingBottom: 12, paddingRight: 6 }}>
                    <Kicker size={9} tracking={1} lines={2}>
                      {row.label}
                    </Kicker>
                  </View>
                  {cards.map((card) => (
                    <View key={card.talent.profile.userId} style={[cell, { paddingVertical: 10 }]}>
                      {row.render(card)}
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>
        </ScrollView>
      </SkeletonHandoff>
    </DarkScope>
  )
}
