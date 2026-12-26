import { useQuery } from "@tanstack/react-query"
import { shortlistDetailSchema, type DeckCard, type Role } from "@workspace/schema"
import { fontFamily } from "@workspace/ui-tokens"
import { Image } from "expo-image"
import { useFocusEffect } from "expo-router"
import { setStatusBarStyle } from "expo-status-bar"
import { useCallback, type ReactNode } from "react"
import { Pressable, Text as RNText, View, type StyleProp, type TextStyle } from "react-native"

import { GlassFill } from "@/components/ui/glass"
import { Icon } from "@/components/ui/icon"
import { mediaUri } from "@/deck/deck-card"
import { useScheme, useTokens } from "@/hooks/use-tokens"
import { haptics } from "@/lib/haptics"
import { cn } from "@/lib/cn"
import { trpcQuery } from "@/trpc/query-client"

/**
 * Shared pieces for the Projects screens (canvas: "Projects — casting a role"): slate labels,
 * pills, stacked faces, and the formatting the rows share.
 */

const dayMonth = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", timeZone: "UTC" })
const dayMonthYear = new Intl.DateTimeFormat("en-NG", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
})
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)

/** "2027-02-03" → "3 Feb". */
export const shortDate = (iso: string) => dayMonth.format(utc(iso))
/** "2027-02-03" → "3 Feb 2027". */
export const longDate = (iso: string) => dayMonthYear.format(utc(iso))

/** "3 – 24 Feb 2027", "28 Feb – 3 Mar 2027", or one end alone. */
export function dateRange(start: string | null, end: string | null) {
  if (start && end) {
    const [a, b] = [utc(start), utc(end)]
    const sameYear = a.getUTCFullYear() === b.getUTCFullYear()
    if (sameYear && a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()} – ${longDate(end)}`
    return `${sameYear ? shortDate(start) : longDate(start)} – ${longDate(end)}`
  }
  if (start) return `From ${longDate(start)}`
  if (end) return `Until ${longDate(end)}`
  return null
}

/** ₦150k, ₦1.2m: compact naira for rate ranges. */
export function nairaCompact(amount: number) {
  if (amount >= 1_000_000) return `₦${+(amount / 1_000_000).toFixed(1)}m`
  if (amount >= 1_000) return `₦${Math.round(amount / 1_000)}k`
  return `₦${amount}`
}

/** "₦150k – ₦300k", "From ₦150k", "Up to ₦300k"; null when neither end is set. */
export function rateRange(min: number | null, max: number | null) {
  if (min !== null && max !== null) return `${nairaCompact(min)} – ${nairaCompact(max)}`
  if (min !== null) return `From ${nairaCompact(min)}`
  if (max !== null) return `Up to ${nairaCompact(max)}`
  return null
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Category, gender and playing age, from the role and its requirements: "ACTORS · FEMALE · PLAYS 25–30". */
export function roleFacts(role: Role): string[] {
  const facts: string[] = []
  if (role.categoryName) facts.push(role.categoryName)
  const gender = role.requirements.gender
  facts.push(gender && "anyOf" in gender ? gender.anyOf.join(" or ") : "Any")
  const from = role.requirements.playing_age_min
  const to = role.requirements.playing_age_max
  const min = from && "min" in from ? (from.min ?? from.max) : undefined
  const max = to && "max" in to ? (to.max ?? to.min) : undefined
  if (min !== undefined || max !== undefined) {
    facts.push(min !== undefined && max !== undefined ? `Plays ${min}–${max}` : `Plays ${min ?? max}`)
  }
  return facts
}

/** A role can only use sensitive filters (and reads as ready to cast) once it has a brief. */
export const roleStatus = (role: Role): "casting" | "brief" => (role.brief ? "casting" : "brief")

/** The talent's lead photo, as the deck shows it. */
export function cardPhoto(card: DeckCard) {
  const lead = card.decision.leadMediaIds[0]
  return lead ? mediaUri(card, lead) : null
}

/**
 * Photos from a shortlist, for thumbnails and face stacks. Shares `shortlist.get`'s cache with
 * the shortlist screen, so opening it after is instant.
 */
export function useShortlistFaces(shortlistId: string | null) {
  const query = useQuery(
    trpcQuery.shortlist.get.queryOptions(
      { shortlistId: shortlistId ?? "" },
      { enabled: !!shortlistId, select: shortlistDetailSchema.parse, staleTime: 60_000 },
    ),
  )
  return (query.data?.entries ?? []).map((entry) => ({
    id: entry.card.talent.profile.userId,
    name: entry.card.talent.profile.displayName,
    uri: cardPhoto(entry.card),
  }))
}

/** A slate label: caps, tracked, Graphite on light (Ash on dark). */
export function Kicker({
  children,
  size = 10,
  tracking = 1,
  color,
  lines = 1,
  style,
}: {
  children: ReactNode
  /** Row labels in a table may wrap; everything else stays on one line. */
  lines?: number
  size?: number
  tracking?: number
  color?: string
  style?: StyleProp<TextStyle>
}) {
  const tokens = useTokens()
  return (
    <RNText
      numberOfLines={lines}
      maxFontSizeMultiplier={1.3}
      style={[
        {
          fontFamily: fontFamily.bodySemibold,
          fontSize: size,
          lineHeight: Math.round(size * 1.3),
          letterSpacing: tracking,
          textTransform: "uppercase",
          fontVariant: ["tabular-nums"],
          color: color ?? tokens.color.textMuted,
        },
        style,
      ]}
    >
      {children}
    </RNText>
  )
}

/**
 * A 26pt pill. `ink` and `alert` carry a status (casting, brief needed); `glass` is for labels that
 * only inform, like a count.
 */
export function Pill({ label, tone }: { label: string; tone: "ink" | "glass" | "alert" }) {
  const classes = {
    ink: "bg-inverse border-inverse",
    glass: "border-text/15",
    // A soft Safelight wash for what needs doing: the deep text keeps it legible.
    alert: "bg-accent/10 border-accent/25",
  }[tone]
  const text = { ink: "text-onInverse", glass: "text-text", alert: "text-dangerText" }[tone]
  return (
    <View className={cn("h-[26px] justify-center rounded-pill border px-2.5", classes)}>
      {tone === "glass" ? <GlassFill /> : null}
      <RNText
        maxFontSizeMultiplier={1.3}
        className={text}
        style={{ fontFamily: fontFamily.bodySemibold, fontSize: 12, lineHeight: 15 }}
      >
        {label}
      </RNText>
    </View>
  )
}

/** A round photo with a ring the colour of what's behind it, so stacked faces read apart. */
export function Face({ uri, size = 32, ring }: { uri: string | null; size?: number; ring: string }) {
  return (
    <View className="rounded-pill" style={{ borderWidth: 2, borderColor: ring }}>
      <View className="bg-surfaceMuted items-center justify-center overflow-hidden rounded-pill" style={{ width: size, height: size }}>
        {uri ? (
          <Image source={{ uri }} style={{ width: size, height: size }} contentFit="cover" />
        ) : (
          <Icon name="person" size={size * 0.55} tone="textMuted" />
        )}
      </View>
    </View>
  )
}

/** Up to three faces overlapped, then "+n" for the rest. */
export function FaceStack({
  faces,
  total,
  size = 32,
  ring,
}: {
  faces: { id: string; uri: string | null }[]
  total: number
  size?: number
  ring: string
}) {
  const shown = faces.slice(0, 3)
  const rest = total - shown.length
  return (
    <View className="flex-row items-center" importantForAccessibility="no-hide-descendants">
      {shown.map((face, i) => (
        <View key={face.id} style={{ marginLeft: i === 0 ? 0 : -(size * 0.31) }}>
          <Face uri={face.uri} size={size} ring={ring} />
        </View>
      ))}
      {rest > 0 ? (
        <View
          className="bg-inverse items-center justify-center rounded-pill"
          style={{ marginLeft: -(size * 0.31), width: size + 4, height: size + 4, borderWidth: 2, borderColor: ring }}
        >
          <RNText
            maxFontSizeMultiplier={1.2}
            className="text-onInverse"
            style={{ fontFamily: fontFamily.bodySemibold, fontSize: 11, lineHeight: 13 }}
          >
            +{rest}
          </RNText>
        </View>
      ) : null}
    </View>
  )
}

/**
 * Light status bar while a screen on Projector is focused (the shortlist and compare), back to
 * the app's own when it blurs.
 */
export function useLightStatusBar() {
  const scheme = useScheme()
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle("light", true)
      return () => setStatusBarStyle(scheme === "dark" ? "light" : "dark", true)
    }, [scheme]),
  )
}

/** A tab drawn as a 34pt badge: ink when selected, glass otherwise. */
export function TabBadge({
  label,
  selected,
  onPress,
  testID,
}: {
  label: string
  selected: boolean
  onPress: () => void
  testID?: string
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={() => {
        if (!selected) haptics.selection()
        onPress()
      }}
      testID={testID}
      className={cn("h-[34px] justify-center rounded-pill border px-4", selected ? "bg-inverse border-inverse" : "border-text/20")}
      hitSlop={5}
    >
      {selected ? null : <GlassFill />}
      <RNText
        maxFontSizeMultiplier={1.3}
        className={selected ? "text-onInverse" : "text-text"}
        style={{ fontFamily: fontFamily.bodySemibold, fontSize: 14, lineHeight: 18 }}
      >
        {label}
      </RNText>
    </Pressable>
  )
}
