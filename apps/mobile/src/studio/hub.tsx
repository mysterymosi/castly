import { portfolioLayoutFor } from "@workspace/core/portfolio-layout"
import { availabilityMonthKey, PHOTO_SLOTS, portfolioContentFromDto, selectRates, type StudioState } from "@workspace/schema"
import { fontFamily, palette } from "@workspace/ui-tokens"
import { Image } from "expo-image"
import { router, type Href } from "expo-router"
import { Pressable, Text as RNText, View, type TextStyle } from "react-native"

import { Icon } from "@/components/ui/icon"
import { Button } from "@/components/ui/button"
import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"
import { mainPhotoUri } from "@/studio/decision-card-preview"
import { editorRoute, sectionMeta, type CoreSectionType } from "@/studio/section-meta"
import { showreelMediaId } from "@/studio/showreel-card"
import { displayLine } from "@/theme/display-line"

/** The slate label: small caps metadata, as on the deck card. */
function Slate({
  children,
  color,
  tracking = 0,
  style,
}: {
  children: string
  color: string
  /** The cover's slate is tracked out; the rows' and the status's are not. */
  tracking?: number
  style?: TextStyle
}) {
  return (
    <RNText
      numberOfLines={1}
      maxFontSizeMultiplier={1.4}
      style={{
        fontFamily: fontFamily.bodySemibold,
        fontSize: 11,
        lineHeight: 13.3,
        letterSpacing: tracking,
        textTransform: "uppercase",
        fontVariant: ["tabular-nums"],
        color,
        ...style,
      }}
    >
      {children}
    </RNText>
  )
}

function categoryNames(state: StudioState) {
  return state.categoryIds.flatMap((id) => {
    const name = state.categories.find((c) => c.id === id)?.name
    return name ? [name] : []
  })
}

/** Opens the Preview modal: the talent's card as bookers see it. */
export function PreviewButton({ onPress }: { onPress: () => void }) {
  const { color } = useTokens()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Preview portfolio"
      onPress={onPress}
      className="active:opacity-70"
      style={{
        height: 44,
        paddingHorizontal: 18,
        borderRadius: 999,
        backgroundColor: color.inverse,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
      }}
    >
      <Icon name="eye" size={17} color={color.onInverse} />
      <RNText style={{ fontFamily: fontFamily.bodySemibold, fontSize: 14, lineHeight: 17, color: color.onInverse }}>
        Preview
      </RNText>
    </Pressable>
  )
}

const COVER_TONE = "#2B2420"
const coverScrim = {
  experimental_backgroundImage: "linear-gradient(180deg, rgba(13, 13, 15, 0) 0%, rgba(13, 13, 15, 0.85) 70%)",
} as const

/** The Main photo as the studio's cover, with the name and slate bookers see on the deck. */
export function StudioCover({ state }: { state: StudioState }) {
  const uri = mainPhotoUri(state)
  const { profile } = state.talent
  const slate = [...categoryNames(state), profile.cityName].filter(Boolean).join(" · ")
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${profile.displayName}. Edit photos`}
      onPress={() => router.push("/studio/photos")}
      className="active:opacity-90"
      style={{ marginHorizontal: 20, height: 190, backgroundColor: COVER_TONE, overflow: "hidden" }}
    >
      {uri ? (
        <Image
          source={{ uri }}
          contentFit="cover"
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
          accessibilityIgnoresInvertColors
        />
      ) : null}
      <View
        style={[
          { position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 40, paddingHorizontal: 16, paddingBottom: 14 },
          coverScrim,
        ]}
      >
        <RNText
          numberOfLines={1}
          maxFontSizeMultiplier={1.2}
          // Design: 30 on a 30pt line, tracked -0.75.
          style={{
            fontFamily: fontFamily.display,
            ...displayLine(30, 30),
            letterSpacing: -0.44,
            color: palette.celluloid,
          }}
        >
          {profile.displayName}
        </RNText>
        {/* On the canvas the slate sits in a 16px line (19.4pt), centred: 3pt of air either side. */}
        {slate ? (
          <Slate color={palette.celluloidSoft} tracking={1} style={{ marginTop: 3, marginBottom: 3.1 }}>
            {slate}
          </Slate>
        ) : null}
      </View>
    </Pressable>
  )
}

/** What the next step earns, in the booker's terms. */
const nextStepReasons: Record<string, string> = {
  showreel: "bookers who filter for one can then find you",
  photos: "the deck leads with them",
  about: "bookers read it before they book",
  credits: "it's the first thing casting checks",
  skills: "searches match on them",
  languages: "searches match on them",
  availability: "bookers filter by dates",
  attributes: "casting filters by them",
  rates: "bookers can filter by budget",
}

function nextStepRoute(key: string): Href | null {
  if (key === "quick_start") return "/studio/quick-start"
  if (key === "category") return "/studio/categories"
  if (key === "showreel") return "/studio/showreel"
  if (key === "photos") return "/studio/photos"
  return editorRoute(key)
}

/** Portfolio completeness and status; the place to publish a draft. */
export function ProgressCard({
  state,
  publishing,
  onPublish,
}: {
  state: StudioState
  publishing?: boolean
  onPublish?: () => void
}) {
  const { color } = useTokens()
  const { completeness } = state
  const { status } = state.talent.profile
  const score = Math.round(completeness.score)
  const next = completeness.nextStep
  const nextRoute = next ? nextStepRoute(next.key) : null
  const reason = next ? nextStepReasons[next.key] : undefined
  const hint =
    status === "suspended"
      ? "Publishing is turned off until the suspension is lifted."
      : next
        ? reason
          ? `${next.label}: ${reason}.`
          : `${next.label}.`
        : status === "live"
          ? "Everything bookers look for is here."
          : "Ready to publish."

  return (
    <View
      style={{
        marginHorizontal: 20,
        marginTop: 16,
        paddingVertical: 14,
        paddingHorizontal: 16,
        backgroundColor: color.surface,
        borderWidth: 1,
        borderColor: color.border,
        gap: 10,
      }}
    >
      <View className="flex-row items-baseline justify-between" style={{ gap: 12 }}>
        <RNText style={{ fontFamily: fontFamily.bodySemibold, fontSize: 15, lineHeight: 18, color: color.text, flexShrink: 1 }}>
          Portfolio {score}% complete
        </RNText>
        <Slate color={status === "suspended" ? color.dangerText : color.textMuted}>{status}</Slate>
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel="Portfolio completeness"
        accessibilityValue={{ min: 0, max: 100, now: score }}
        style={{ height: 6, backgroundColor: color.surfaceMuted, flexDirection: "row" }}
      >
        <View style={{ width: `${Math.min(100, Math.max(0, score))}%`, backgroundColor: color.text }} />
      </View>
      <Pressable
        accessibilityRole={nextRoute ? "button" : "text"}
        disabled={!nextRoute}
        onPress={() => nextRoute && router.push(nextRoute)}
        className="active:opacity-60"
      >
        <RNText style={{ fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18.2, color: color.textMuted }}>{hint}</RNText>
      </Pressable>
      {status === "draft" && onPublish ? (
        <Button
          label="Publish"
          size="md"
          loading={publishing}
          disabled={publishing || !completeness.canPublish}
          onPress={onPublish}
          className="mt-1"
        />
      ) : null}
    </View>
  )
}

/**
 * What a casting detail is, as the canvas lists them ("HEIGHT · LANGUAGES"): the label without its
 * unit, and a from/to pair read once ("Playing age from" + "Playing age to" → "Playing age").
 */
function attributeName(label: string) {
  return label
    .replace(/\s*\([^)]*\)$/, "")
    .replace(/\s+(from|to|min|max)$/i, "")
    .trim()
}

function monthValue(month: string, status: string) {
  const [year, m] = month.split("-").map(Number)
  const name = new Intl.DateTimeFormat("en-NG", { month: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(year!, m! - 1, 1))
  )
  return `${status === "booked" ? "Booked" : status === "partial" ? "Some days" : "Free"} ${name}`
}

function count(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`
}

/** The slate under a section's row, or null while it is empty (and off the portfolio). */
function sectionSummary(type: CoreSectionType, state: StudioState): string | null {
  const { content, profile } = state.talent
  const join = (items: string[]) => (items.length ? items.join(" · ") : null)
  switch (type) {
    case "about":
      return profile.bio?.trim() ? "Bio" : null
    case "showreel":
      return showreelMediaId(state) ? "1 video" : null
    case "credits": {
      if (!content.credits.length) return null
      const verified = content.credits.filter((c) => c.verified).length
      return [count(content.credits.length, "credit"), verified ? `${verified} verified` : null].filter(Boolean).join(" · ")
    }
    case "attributes":
      return join([...new Set(content.attributes.map((a) => attributeName(a.label)))].slice(0, 3))
    case "skills":
      return content.skills.length ? count(content.skills.length, "skill") : null
    case "languages":
      return join([...content.languages.map((l) => l.name), ...content.accents.map((a) => `${a.name} accent`)])
    case "availability": {
      // The next three months; stored rows can include ones already past.
      const now = availabilityMonthKey(new Date())
      return join(content.availability.filter((m) => m.month >= now).slice(0, 3).map((m) => monthValue(m.month, m.status)))
    }
    case "rates": {
      const rates = selectRates({ showCurrency: true }, portfolioContentFromDto(state.talent))
      return rates.length ? count(rates.length, "rate") : null
    }
    default:
      return null
  }
}

type HubRowSpec = {
  key: string
  title: string
  /** Null while empty: the row then reads "Not added yet" with an Add link. */
  summary: string | null
  emptyLabel?: string
  href: Href
}

function ChevronRight({ color }: { color: string }) {
  return (
    <Icon name="chevron-right" size={18} color={color} />
  )
}

function HubRow({ row }: { row: HubRowSpec }) {
  const { color } = useTokens()
  const empty = row.summary === null
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${row.title}, ${empty ? (row.emptyLabel ?? "not added yet") : row.summary}`}
      accessibilityHint={empty ? "Add" : "Edit"}
      onPress={() => router.push(row.href)}
      className="active:opacity-60"
      style={{
        // The canvas row is 58 plus its border, which it draws outside the box.
        minHeight: 59,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 16,
        borderBottomWidth: 1,
        borderBottomColor: color.border,
      }}
    >
      <View style={{ flexShrink: 1, gap: 2 }}>
        <RNText style={{ fontFamily: fontFamily.bodySemibold, fontSize: 16, lineHeight: 19.4, color: color.text }}>
          {row.title}
        </RNText>
        {empty ? (
          <RNText style={{ fontFamily: fontFamily.bodyMedium, fontSize: 13, lineHeight: 15.7, color: color.accentText }}>
            {row.emptyLabel ?? "Not added yet"}
          </RNText>
        ) : (
          <Slate color={color.textMuted}>{row.summary!}</Slate>
        )}
      </View>
      {empty ? (
        <View>
          <RNText style={{ fontFamily: fontFamily.bodySemibold, fontSize: 14, lineHeight: 17, color: color.text }}>Add</RNText>
          {/* The canvas's underline: 4pt below the text, drawn so it matches across fonts. */}
          <View style={{ position: "absolute", left: 0, right: 0, top: 17.6, height: 1.3, backgroundColor: color.text }} />
        </View>
      ) : (
        <ChevronRight color={color.text} />
      )}
    </Pressable>
  )
}

/**
 * The studio's rows: photos, what you do, highlights and the canvas, then the portfolio's
 * sections in the order bookers see them (fixed by the primary category). Each opens its editor.
 */
export function HubRows({ state }: { state: StudioState }) {
  const { color } = useTokens()
  const { talent } = state
  const photos = talent.photoMediaIds.length
  const categories = categoryNames(state)
  const facts = talent.profile.cardConfig.highlightFacts.filter((f) => f.trim()).length
  const canvasId = talent.profile.cardConfig.canvasMediaId
  const canvas = canvasId ? state.media[canvasId] : undefined

  const rows: HubRowSpec[] = [
    {
      key: "photos",
      title: "Photos",
      summary: photos ? `${photos} of ${PHOTO_SLOTS} photos · 1 main` : null,
      href: "/studio/photos",
    },
    {
      key: "categories",
      title: "What you do",
      summary: categories.length ? categories.join(" · ") : null,
      emptyLabel: "Not picked: you won't show up for roles",
      href: "/studio/categories",
    },
    {
      key: "highlights",
      title: "Highlights",
      summary: facts ? `${count(facts, "fact")} on your card` : null,
      href: "/studio/highlights",
    },
    {
      key: "canvas",
      title: "Canvas",
      summary: canvas
        ? [canvas.kind === "image" ? "Photo" : "Video", talent.profile.cardConfig.canvasEnabled ? null : "Off"]
            .filter(Boolean)
            .join(" · ")
        : null,
      href: "/studio/canvas",
    },
  ]

  const primary = state.categories.find((c) => c.id === state.categoryIds[0])
  for (const type of portfolioLayoutFor(primary?.kind ?? null)) {
    const href: Href | null = type === "showreel" ? "/studio/showreel" : editorRoute(type)
    if (!href) continue
    rows.push({ key: type, title: sectionMeta[type].label, summary: sectionSummary(type, state), href })
  }

  return (
    <View style={{ marginHorizontal: 20, marginTop: 16, borderTopWidth: 1, borderTopColor: color.text }}>
      {rows.map((row) => (
        <HubRow key={row.key} row={row} />
      ))}
    </View>
  )
}

/** The screen title, set as the canvas sets it (33 on its natural line, tracked -0.82). */
export function StudioTitle() {
  return (
    <Text
      variant="display-sm"
      accessibilityRole="header"
      className="tracking-[-0.82px]"
      style={displayLine(33)}
    >
      Studio
    </Text>
  )
}
