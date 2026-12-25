import { Host, Slider } from "@expo/ui"
import { accessibilityLabel as swiftLabel } from "@expo/ui/swift-ui/modifiers"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { fontFamily, palette } from "@workspace/ui-tokens"
import {
  AVAILABILITY_WINDOW_MONTHS,
  SEARCH_QUERY_MAX_LENGTH,
  availabilityMonthKey,
  talentFiltersSchema,
  type RoleRequirement,
  type SearchFilterOptions,
  type TalentFilters,
} from "@workspace/schema"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { KeyboardAvoidingView, Modal, Platform, Pressable, Text as RNText, ScrollView, TextInput, useWindowDimensions, View } from "react-native"
import Animated, { FadeIn, SlideInDown } from "react-native-reanimated"
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context"

import { errorMessage } from "@/auth/session-provider"
import { Button } from "@/components/ui/button"
import { Icon, type IconName } from "@/components/ui/icon"
import { SkeletonHandoff, SkeletonLine } from "@/components/ui/skeleton"
import { ErrorState, InlineError } from "@/components/ui/states"
import { SwitchTrack } from "@/components/ui/switch"
import { Text } from "@/components/ui/text"
import { TextField } from "@/components/ui/text-field"
import { SavedFilters } from "@/deck/saved-filters"
import { useTokens } from "@/hooks/use-tokens"
import { cn } from "@/lib/cn"
import { haptics } from "@/lib/haptics"
import { displayLine } from "@/theme/display-line"
import { trpcQuery } from "@/trpc/query-client"

type Range = { min: string; max: string }
type Ranges = Record<string, Range | undefined>
const emptyRange: Range = { min: "", max: "" }
const tabs = ["Basic", "Advanced"] as const
type Tab = (typeof tabs)[number]

type FilterEditor = {
  id: string
  title: string
  icon: IconName
  summary?: string
  content: ReactNode
}

function range(min?: number, max?: number): Range {
  return { min: min?.toString() ?? "", max: max?.toString() ?? "" }
}

function initialRanges(filters: TalentFilters): Ranges {
  const attrs = filters.attributes ?? {}
  const ages = { from: attrs.playing_age_max, to: attrs.playing_age_min }
  const ranges: Ranges = {
    rate: range(filters.rateDayMin, filters.rateDayMax),
    age: range(ages.from && "min" in ages.from ? ages.from.min : undefined,
      ages.to && "max" in ages.to ? ages.to.max : undefined),
  }
  for (const [key, value] of Object.entries(attrs)) {
    if (key !== "playing_age_min" && key !== "playing_age_max" && ("min" in value || "max" in value)) {
      ranges[key] = range(value.min, value.max)
    }
  }
  return ranges
}

function numeric(value: string) {
  const text = value.trim()
  if (!text) return undefined
  return /^\d+(\.\d{1,2})?$/.test(text) ? Number(text) : Number.NaN
}

/**
 * Whether an attribute describes any of the selected categories. With no category selected, or
 * an attribute that applies everywhere, it is shown.
 */
function appliesTo(definition: SearchFilterOptions["attributes"][number], categoryIds: string[] | undefined) {
  return !categoryIds?.length || definition.appliesToCategoryIds.length === 0 ||
    definition.appliesToCategoryIds.some((id) => categoryIds.includes(id))
}

/** `hidden`: attribute keys that don't apply to the selected categories. Their values are dropped. */
function buildFilters(draft: TalentFilters, ranges: Ranges, hidden: ReadonlySet<string>) {
  const attributes = { ...draft.attributes }
  const { attributes: _attributes, ...rest } = draft
  const filters = Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)) as TalentFilters
  // Controls only write changed ranges. Saved sets may contain bounds the sliders don't represent.
  const initial = initialRanges(draft)
  for (const [key, value] of Object.entries(ranges)) {
    if (!value || hidden.has(key) || (key === "age" && hidden.has("playing_age_min") && hidden.has("playing_age_max"))) continue
    const original = initial[key] ?? emptyRange
    if (original.min === value.min && original.max === value.max) continue
    const min = numeric(value.min)
    const max = numeric(value.max)
    if ((min !== undefined && !Number.isFinite(min)) || (max !== undefined && !Number.isFinite(max)) ||
      (min !== undefined && max !== undefined && min > max)) return null
    if (key === "rate") {
      delete filters.rateDayMin
      delete filters.rateDayMax
      if (min !== undefined) filters.rateDayMin = min
      if (max !== undefined) filters.rateDayMax = max
    } else if (key === "age") {
      delete attributes.playing_age_min
      delete attributes.playing_age_max
      if (min !== undefined) attributes.playing_age_max = { min }
      if (max !== undefined) attributes.playing_age_min = { max }
    } else {
      delete attributes[key]
      if (min !== undefined || max !== undefined) attributes[key] = { min, max }
    }
  }
  for (const key of hidden) delete attributes[key]
  if (Object.keys(attributes).length) filters.attributes = attributes
  return talentFiltersSchema.safeParse(filters)
}

function toggle(values: string[] | undefined, id: string, max: number) {
  const current = values ?? []
  if (!current.includes(id) && current.length >= max) return current
  const next = current.includes(id) ? current.filter((value) => value !== id) : [...current, id]
  return next.length ? next : undefined
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <Text variant="caption" tone="muted" accessibilityRole="header">{title}</Text>
      {children}
    </View>
  )
}

type Choice = { id: string; name: string }

function Choices({ options, selected, onToggle }: {
  options: readonly Choice[]
  selected: readonly string[] | undefined
  onToggle: (id: string) => void
}) {
  if (!options.length) return <Text tone="muted">No options available.</Text>
  return (
    <View className="overflow-hidden rounded-lg border border-border">
      {options.map(({ id, name }, index) => {
        const checked = selected?.includes(id) ?? false
        return (
          <Pressable key={id} accessibilityRole="checkbox" accessibilityLabel={name} accessibilityState={{ checked }}
            onPress={() => onToggle(id)}
            className={cn("min-h-12 flex-row items-center gap-3 px-3 py-2 active:bg-surfaceMuted",
              index > 0 && "border-t border-border")}>
            <View className={cn("size-5 items-center justify-center rounded-sm border",
              checked ? "border-accent bg-accent" : "border-borderStrong")}>
              {checked ? <Icon name="check" size={13} tone="onAccent" /> : null}
            </View>
            <Text variant="body-sm" className="flex-1">{name}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/**
 * One filter in the list, as designed: the name on the left, what it's set to on the right, on a
 * hairline. "Any" when it's not set. Opens its editor sheet.
 */
function FilterRow({ editor, onOpen }: { editor: FilterEditor; onOpen: () => void }) {
  const { scheme, color } = useTokens()
  // A set value stands out from the muted "Any" in both schemes.
  const setTone = scheme === "dark" ? palette.celluloidSoft : color.text
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={editor.title}
      accessibilityValue={{ text: editor.summary ?? "Any" }}
      onPress={onOpen}
      className="border-border flex-row items-center justify-between border-b active:opacity-70"
      style={{ minHeight: 56, gap: 16 }}
    >
      <RNText maxFontSizeMultiplier={1.4} style={[rowLabel, { color: color.text }]}>{editor.title}</RNText>
      <RNText
        numberOfLines={1}
        maxFontSizeMultiplier={1.4}
        style={[rowValue, { color: editor.summary ? setTone : color.textMuted }]}
      >
        {editor.summary ?? "Any"}
      </RNText>
    </Pressable>
  )
}

/** A yes/no filter in the list: the name and the design's pill switch, on a hairline. */
function SwitchRow({ label, value, onChange }: {
  label: string
  value: boolean
  onChange: (value: boolean) => void
}) {
  const { color } = useTokens()
  const [pressed, setPressed] = useState(false)
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      aria-checked={value}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      onPress={() => {
        haptics.selection()
        onChange(!value)
      }}
      className="border-border flex-row items-center justify-between border-b"
      style={{ minHeight: 57, gap: 16 }} // the canvas row is 56 plus its border, unlike the 56 border-box FilterRow
    >
      <RNText maxFontSizeMultiplier={1.4} style={[rowLabel, { color: color.text, flexShrink: 1 }]}>{label}</RNText>
      <SwitchTrack value={value} pressed={pressed} tone="inverse" />
    </Pressable>
  )
}

/** Design: 500 15px for the name, 400 14px for the value. */
const rowLabel = { fontFamily: fontFamily.bodyMedium, fontSize: 15, lineHeight: 18 } as const
const rowValue = { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 17, flexShrink: 1, textAlign: "right" } as const

/** The keyword search, as designed: a 13px label, a 48pt field with a 1.5pt edge, a 12px hint. */
function KeywordField({ value, error, onChangeText }: {
  value: string
  error?: string
  onChangeText: (text: string) => void
}) {
  const { color } = useTokens()
  const [focused, setFocused] = useState(false)
  const edge = error ? color.dangerText : focused || value ? color.text : color.border
  return (
    <View style={{ gap: 6 }}>
      <RNText maxFontSizeMultiplier={1.4} style={{ color: color.text, fontFamily: fontFamily.bodySemibold, fontSize: 13, lineHeight: 16 }}>
        Portfolio keywords
      </RNText>
      <TextInput
        accessibilityLabel="Portfolio keywords"
        accessibilityHint="Matches words in names, bios and credits"
        placeholder="Name, bio or credit"
        placeholderTextColor={color.textMuted}
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        maxLength={SEARCH_QUERY_MAX_LENGTH}
        autoCorrect={false}
        returnKeyType="done"
        maxFontSizeMultiplier={1.4}
        style={{
          height: 50, // matches the canvas, whose 1.5pt border draws outside a 48pt content box
          borderRadius: 10,
          borderWidth: 1.5,
          borderColor: edge,
          backgroundColor: color.surface,
          color: color.text,
          paddingHorizontal: 14,
          fontFamily: fontFamily.bodyMedium,
          fontSize: 16,
        }}
      />
      {error ? (
        <Text variant="footnote" tone="danger">{error}</Text>
      ) : (
        <RNText maxFontSizeMultiplier={1.4} style={{ color: color.textMuted, fontFamily: fontFamily.body, fontSize: 12, lineHeight: 15 }}>
          Names, bios and credits. “Quotes” for a phrase, -word to exclude.
        </RNText>
      )}
    </View>
  )
}

/** The keyword field, then the filter rows, before their options load. */
function FiltersSkeleton() {
  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 6 }}>
        <SkeletonLine lineHeight={16} width="26%" />
        <View className="border-border bg-surface" style={{ height: 50, borderRadius: 10, borderWidth: 1.5 }} />
        <SkeletonLine lineHeight={15} width="84%" />
      </View>
      <View className="border-border border-t">
        {(["22%", "30%", "18%", "26%", "34%", "24%"] as const).map((width) => (
          <View key={width} className="border-border flex-row items-center border-b" style={{ height: 56, gap: 16 }}>
            <View className="flex-1">
              <SkeletonLine lineHeight={18} width={width} />
            </View>
            <SkeletonLine lineHeight={17} width={56} />
          </View>
        ))}
      </View>
    </View>
  )
}

/** Why sensitive preferences are locked: a hairline card with the lock, as designed. */
function SensitiveNote() {
  const { scheme, color } = useTokens()
  const soft = scheme === "dark" ? palette.celluloidSoft : color.textMuted
  return (
    <View className="border-border flex-row items-start rounded-lg border" style={{ padding: 14, gap: 12 }}>
      <View style={{ marginTop: 1 }}>
        <Icon name="lock" size={20} color={soft} />
      </View>
      <RNText maxFontSizeMultiplier={1.4} style={{ flex: 1, color: soft, fontFamily: fontFamily.body, fontSize: 13, lineHeight: 19 }}>
        <RNText style={{ color: color.text, fontFamily: fontFamily.bodySemibold }}>Sensitive preferences</RNText>
        {" "}open in Advanced once this role has a written brief. They shape ranking only, never who is left out.
      </RNText>
    </View>
  )
}

/** A naira amount the way bookers say it: ₦50k, ₦1.2m. */
function naira(amount: number) {
  if (amount >= 1_000_000) return `₦${Number((amount / 1_000_000).toFixed(1))}m`
  if (amount >= 1_000) return `₦${Number((amount / 1_000).toFixed(1))}k`
  return `₦${amount}`
}

function FilterSlider({ label, value, min, max, step = 1, onChange }: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
}) {
  const { scheme, color } = useTokens()
  return (
    <Host matchContents={{ vertical: true }} colorScheme={scheme} seedColor={color.accent}>
      <Slider
        value={Math.min(max, Math.max(min, value))}
        min={min}
        max={max}
        step={step}
        onValueChange={onChange}
        modifiers={Platform.OS === "ios" ? [swiftLabel(label)] : undefined}
      />
    </Host>
  )
}

function FilterSheet({ editor, onClose }: { editor: FilterEditor | undefined; onClose: () => void }) {
  const { height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  if (!editor) return null

  // Keep the sheet inside the filter modal's RN surface. A second native presentation made
  // the hosted option rows unreliable to tap and unreachable by accessibility tools on iOS.
  return (
    <View className="absolute inset-0 justify-end" accessibilityViewIsModal>
      <Animated.View entering={FadeIn.duration(180)} className="absolute inset-0">
        <Pressable
          accessible={false}
          onPress={onClose}
          className="absolute inset-0"
          style={{ backgroundColor: palette.projector, opacity: 0.48 }}
        />
      </Animated.View>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} pointerEvents="box-none">
        <Animated.View entering={SlideInDown.duration(240)}>
          <View className="gap-4 rounded-t-xl border-t border-border bg-surface px-5 pt-5"
            style={{ paddingBottom: Math.max(insets.bottom, 16) }}>
            <Text variant="title" accessibilityRole="header">{editor.title}</Text>
            <ScrollView style={{ maxHeight: Math.round(height * 0.42) }}
              contentContainerClassName="gap-3" keyboardShouldPersistTaps="handled">
              {editor.content}
            </ScrollView>
            <Button label="Done" onPress={onClose} />
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  )
}

type PanelProps = {
  initial: TalentFilters
  roleId: string | null
  onClose: () => void
  onApply: (filters: TalentFilters) => void
}

/** Mounts with a separate draft each time. Closing the panel discards unapplied changes. */
export function FilterPanel({ initial, roleId, onClose, onApply }: PanelProps) {
  const [draft, setDraft] = useState(initial)
  const [ranges, setRanges] = useState(() => initialRanges(initial))
  const [tab, setTab] = useState<Tab>("Basic")
  const [editorId, setEditorId] = useState<string | null>(null)
  const [loadedName, setLoadedName] = useState<string | null>(null)
  const options = useQuery(trpcQuery.search.filterOptions.queryOptions({ roleId }, { staleTime: 60_000 }))
  const catalog = options.data
  // A crew-only search can't be narrowed by height: hide attributes outside the chosen categories.
  const hidden = useMemo(() => {
    if (!catalog) return new Set<string>()
    const visible = new Set(catalog.attributes.filter((def) => appliesTo(def, draft.categoryIds)).map(({ key }) => key))
    const keys = [...Object.keys(draft.attributes ?? {}), ...Object.keys(ranges),
      ...catalog.attributes.map(({ key }) => key), "playing_age_min", "playing_age_max"]
    return new Set(keys.filter((key) => key !== "rate" && key !== "age" && !visible.has(key)))
  }, [catalog, draft.attributes, draft.categoryIds, ranges])
  const result = useMemo(() => buildFilters(draft, ranges, hidden), [draft, ranges, hidden])
  const filters = result?.success ? result.data : null
  const [countFilters, setCountFilters] = useState(filters)
  const count = useQuery(trpcQuery.search.count.queryOptions({ roleId, filters: countFilters ?? {} }, {
    enabled: Boolean(catalog) && filters !== null && filters === countFilters,
    placeholderData: keepPreviousData,
    retry: false,
  }))
  useEffect(() => {
    if (filters === countFilters) return
    const timer = setTimeout(() => setCountFilters(filters), 250)
    return () => clearTimeout(timer)
  }, [filters, countFilters])

  const updating = filters !== countFilters || count.isFetching || count.isPlaceholderData
  const paused = count.fetchStatus === "paused"
  // The count is a guide, not a gate: valid filters can always be applied, even when the count
  // is slow, offline or failing. The deck reports its own errors.
  const ready = filters !== null
  const validationMessage = result === null ? "Enter valid ranges. The minimum must be at most the maximum."
    : !result.success ? result.error.issues[0]?.message : undefined
  const queryError = result && !result.success
    ? result.error.issues.find(({ path }) => path[0] === "query")?.message : undefined
  const countLabel = validationMessage ? null
    : paused ? "Connect to update the count"
      : count.isError && !updating ? "Count unavailable"
        : updating || !count.data ? "Updating count…"
          : count.data.count === 1 ? "1 matching talent"
            : `${typeof count.data.count === "number" ? count.data.count.toLocaleString() : count.data.count} matching talents`

  function setAttribute(key: string, value?: RoleRequirement) {
    setDraft((current) => {
      const attributes = { ...current.attributes }
      if (value) attributes[key] = value
      else delete attributes[key]
      return { ...current, attributes }
    })
  }

  function toggleList(key: "categoryIds" | "languageIds" | "accentIds" | "skillIds" | "availabilityMonths", id: string, max: number) {
    setDraft((current) => ({ ...current, [key]: toggle(current[key], id, max) }))
  }

  function rangeFields(key: string, label: string) {
    const value = ranges[key] ?? emptyRange
    const update = (field: keyof Range, text: string) => {
      setRanges((current) => ({ ...current, [key]: { ...(current[key] ?? emptyRange), [field]: text } }))
    }
    return (
      <View className="flex-row gap-3">
        <TextField className="flex-1" label={`Minimum ${label}`} keyboardType="decimal-pad"
          maxLength={13} value={value.min} onChangeText={(text) => update("min", text)} />
        <TextField className="flex-1" label={`Maximum ${label}`} keyboardType="decimal-pad"
          maxLength={13} value={value.max} onChangeText={(text) => update("max", text)} />
      </View>
    )
  }

  function playingAgeEditor() {
    const value = ranges.age ?? emptyRange
    const min = numeric(value.min)
    const max = numeric(value.max)
    function update(bound: keyof Range, next: number) {
      setRanges((current) => {
        const previous = current.age ?? emptyRange
        const other = numeric(bound === "min" ? previous.max : previous.min)
        const constrained = other !== undefined && Number.isFinite(other)
          ? bound === "min" ? Math.min(next, other) : Math.max(next, other)
          : next
        return { ...current, age: { ...previous, [bound]: String(constrained) } }
      })
    }
    return (
      <View className="gap-3">
        <Text variant="label">Minimum playing age</Text>
        <FilterSlider label="Minimum playing age" value={Number.isFinite(min) ? min! : 0} min={0} max={100}
          onChange={(next) => update("min", next)} />
        <Text variant="label">Maximum playing age</Text>
        <FilterSlider label="Maximum playing age" value={Number.isFinite(max) ? max! : 100} min={0} max={100}
          onChange={(next) => update("max", next)} />
        {rangeFields("age", "age")}
      </View>
    )
  }

  const attributes = new Map(catalog?.attributes.map((attribute) => [attribute.key, attribute]))
  const cityId = draft.radius?.cityId ?? draft.cityIds?.[0]
  const city = catalog?.cities.find((item) => item.id === cityId)
  const months = useMemo(() => {
    const label = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" })
    const now = new Date()
    return Array.from({ length: AVAILABILITY_WINDOW_MONTHS }, (_, offset) => {
      const id = availabilityMonthKey(now, offset)
      return { id, name: label.format(new Date(`${id}-01T00:00:00Z`)) }
    })
  }, [])

  function attributeControl(def: SearchFilterOptions["attributes"][number]) {
    const value = draft.attributes?.[def.key]
    const selections = value && "anyOf" in value ? value.anyOf : undefined
    switch (def.dataType) {
      case "number":
        return rangeFields(def.key, def.label.toLowerCase())
      case "boolean": {
        const equals = value && "equals" in value ? value.equals : undefined
        return (
          <Choices options={[{ id: "yes", name: "Yes" }, { id: "no", name: "No" }]}
            selected={equals === undefined ? undefined : [equals ? "yes" : "no"]}
            onToggle={(id) => setAttribute(def.key, (id === "yes") === equals ? undefined : { equals: id === "yes" })} />
        )
      }
      case "select":
      case "multi_select":
        return (
          <Choices options={(def.options ?? []).map((id) => ({ id, name: id.replaceAll("_", " ") }))}
            selected={selections} onToggle={(id) => {
              const anyOf = toggle(selections, id, 20)
              setAttribute(def.key, anyOf ? { anyOf } : undefined)
            }} />
        )
      case "text":
        return (
          <TextField label={def.label} maxLength={80} value={selections?.[0] ?? ""}
            onChangeText={(text) => setAttribute(def.key, text.trim() ? { anyOf: [text] } : undefined)} />
        )
    }
  }

  function rangeSummary(key: string, unit = "") {
    const { min, max } = ranges[key] ?? emptyRange
    if (min && max) return `${min}–${max}${unit}`
    if (min) return `From ${min}${unit}`
    if (max) return `Up to ${max}${unit}`
  }

  function rateSummary() {
    const min = numeric(ranges.rate?.min ?? "")
    const max = numeric(ranges.rate?.max ?? "")
    const ok = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n)
    if (ok(min) && ok(max)) return `${naira(min)} – ${naira(max)}`
    if (ok(min)) return `From ${naira(min)}`
    if (ok(max)) return `Up to ${naira(max)}`
  }

  function choiceSummary(options: readonly Choice[], ids: string[] | undefined) {
    return options.filter(({ id }) => ids?.includes(id)).map(({ name }) => name).join(", ") || undefined
  }

  function attributeEditor(key: string, icon: IconName, tier: "standard" | "sensitive" = "standard"): FilterEditor[] {
    const definition = attributes.get(key)
    if (definition?.tier !== tier || hidden.has(key)) return []
    const value = draft.attributes?.[key]
    return [{
      id: key, title: definition.label, icon, content: attributeControl(definition),
      summary: value && "anyOf" in value ? value.anyOf.join(", ").replaceAll("_", " ")
        : value && "equals" in value ? (value.equals ? "Yes" : "No") : rangeSummary(key),
    }]
  }

  const basicEditors: FilterEditor[] = catalog ? [
    {
      id: "category", title: "Category", icon: "layers",
      summary: choiceSummary(catalog.categories, draft.categoryIds),
      content: <Choices options={catalog.categories} selected={draft.categoryIds}
        onToggle={(id) => toggleList("categoryIds", id, 20)} />,
    },
    {
      id: "location", title: "Location", icon: "location",
      summary: city && (draft.radius ? `${city.name} · within ${draft.radius.km} km` : city.name),
      content: <>
        {/* The distance sits with the city it's measured from (the row reads "Lagos · within 25 km"). */}
        {city?.supportsRadius ? (
          <View className="gap-2 pb-2">
            <Text variant="label">{draft.radius ? `Within ${draft.radius.km} km of ${city.name}` : `${city.name} only`}</Text>
            <FilterSlider label="Distance from selected city" value={draft.radius?.km ?? 0}
              min={0} max={1000} step={25}
              onChange={(km) => setDraft((current) => ({
                ...current, radius: km ? { cityId: city.id, km } : undefined, cityIds: km ? undefined : [city.id],
              }))} />
          </View>
        ) : null}
        <Choices options={catalog.cities} selected={cityId ? [cityId] : undefined}
          onToggle={(id) => setDraft((current) => ({ ...current, cityIds: cityId === id ? undefined : [id], radius: undefined }))} />
      </>,
    },
    {
      id: "availability", title: "Available", icon: "calendar",
      summary: choiceSummary(months, draft.availabilityMonths),
      content: <>
        <Text variant="footnote" tone="muted">Talent must be free or partly free in every selected month.</Text>
        <Choices options={months} selected={draft.availabilityMonths}
          onToggle={(id) => toggleList("availabilityMonths", id, AVAILABILITY_WINDOW_MONTHS)} />
      </>,
    },
    {
      id: "rate", title: "Day rate", icon: "briefcase", summary: rateSummary(),
      content: rangeFields("rate", "day rate (₦)"),
    },
    {
      id: "languages", title: "Languages", icon: "chat", summary: choiceSummary(catalog.languages, draft.languageIds),
      content: <Choices options={catalog.languages} selected={draft.languageIds}
        onToggle={(id) => toggleList("languageIds", id, 30)} />,
    },
    ...attributeEditor("experience_years", "star"),
  ] : []

  const onCamera: FilterEditor[] = catalog ? [
    ...(!hidden.has("playing_age_min") || !hidden.has("playing_age_max") ? [{
      id: "age", title: "Playing age", icon: "person" as const, summary: rangeSummary("age"),
      content: playingAgeEditor(),
    }] : []),
    ...attributeEditor("height_cm", "person"),
    ...attributeEditor("hair", "person"),
    ...attributeEditor("visible_tattoos", "person"),
    ...attributeEditor("visible_piercings", "person"),
    {
      id: "accents", title: "Accents", icon: "chat", summary: choiceSummary(catalog.accents, draft.accentIds),
      content: <Choices options={catalog.accents} selected={draft.accentIds}
        onToggle={(id) => toggleList("accentIds", id, 30)} />,
    },
    {
      id: "skills", title: "Skills", icon: "star", summary: choiceSummary(catalog.skills, draft.skillIds),
      content: <Choices options={catalog.skills} selected={draft.skillIds}
        onToggle={(id) => toggleList("skillIds", id, 30)} />,
    },
  ] : []
  const crewCategories = catalog?.categories.filter(({ kind }) => kind === "crew")
  const crew: FilterEditor[] = crewCategories ? [
    {
      id: "discipline", title: "Discipline", icon: "briefcase",
      summary: choiceSummary(crewCategories, draft.categoryIds),
      content: <Choices options={crewCategories} selected={draft.categoryIds}
        onToggle={(id) => toggleList("categoryIds", id, 20)} />,
    },
    ...attributeEditor("equipment", "film"),
    ...attributeEditor("software", "layers"),
    ...attributeEditor("genres", "film"),
  ] : []
  const sensitive = catalog?.attributes.flatMap(({ key, tier }) =>
    tier === "sensitive" ? attributeEditor(key, "lock", tier) : []) ?? []
  const savedEditor: FilterEditor = {
    id: "saved-filters", title: "Saved filters", icon: "bookmark", summary: loadedName ?? undefined,
    content: <SavedFilters roleId={roleId} current={catalog ? filters : null} unavailable={hidden} onLoad={(saved) => {
      setDraft(saved.filters)
      setRanges(initialRanges(saved.filters))
      setLoadedName(saved.name)
      setEditorId(null)
    }} />,
  }
  const editor = [savedEditor, ...basicEditors, ...onCamera, ...crew, ...sensitive].find(({ id }) => id === editorId)
  const skippedAttributes = loadedName && Object.keys(draft.attributes ?? {}).some((key) => hidden.has(key))

  function row(item: FilterEditor) {
    return <FilterRow key={item.id} editor={item} onOpen={() => setEditorId(item.id)} />
  }

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen"
      onRequestClose={editor ? () => setEditorId(null) : onClose}>
      {/* Its own provider: the tabs zero the bottom inset for their screens, and this is full screen. */}
      <SafeAreaProvider>
        <View className="flex-1 bg-bg">
          <View className="flex-1" accessibilityElementsHidden={Boolean(editor)}
            importantForAccessibility={editor ? "no-hide-descendants" : "auto"}>
            <PanelBody
              tab={tab}
              onTab={setTab}
              onClose={onClose}
              countLabel={countLabel}
              showLabel={!validationMessage && !updating && count.data && typeof count.data.count === "number"
                ? `Show ${count.data.count.toLocaleString()} ${count.data.count === 1 ? "talent" : "talents"}`
                : "Show talents"}
              notices={<>
                {validationMessage ? <InlineError message={validationMessage} /> : null}
                {count.isError && !updating && !validationMessage ? (
                  <View className="gap-2">
                    <InlineError message={errorMessage(count.error, "Could not count matching talent")} />
                    <Button label="Retry count" size="md" variant="secondary" onPress={() => void count.refetch()} />
                  </View>
                ) : null}
              </>}
              canApply={ready && Boolean(catalog)}
              onClear={() => { setDraft({}); setRanges({}); setLoadedName(null) }}
              onApply={() => { if (ready && filters) onApply(filters) }}
            >
              {loadedName ? (
                <View className="gap-1" accessibilityLiveRegion="polite">
                  <Text variant="body-strong">Loaded “{loadedName}”</Text>
                  {skippedAttributes ? <Text variant="footnote" tone="muted">
                    Some saved attributes are unavailable for this role and will be skipped.
                  </Text> : null}
                </View>
              ) : null}
              {!catalog && (options.isError || options.fetchStatus === "paused") ? (
                <ErrorState message={errorMessage(options.error, "Connect to load filter options")}
                  onRetry={() => void options.refetch()} />
              ) : (
                <SkeletonHandoff loading={!catalog} label="Loading filters" skeleton={<FiltersSkeleton />}>
                  <View style={{ gap: 16 }}>
                    {catalog ? (
                      tab === "Basic" ? (
                        <>
                          <KeywordField value={draft.query ?? ""} error={queryError}
                            onChangeText={(query) => setDraft((current) => ({ ...current, query }))} />
                          <View className="border-border border-t">
                            {basicEditors.slice(0, 5).map(row)}
                            <SwitchRow label="ID verified only" value={draft.idVerified ?? false}
                              onChange={(on) => setDraft((current) => ({ ...current, idVerified: on ? true : undefined }))} />
                            <SwitchRow label={cityId ? "Include talent who travel" : "Willing to travel"}
                              value={draft.willingToTravel ?? false}
                              onChange={(on) => setDraft((current) => ({ ...current, willingToTravel: on ? true : undefined }))} />
                            {basicEditors.slice(5).map(row)}
                            {row(savedEditor)}
                          </View>
                          {!catalog.sensitiveAllowed ? <SensitiveNote /> : null}
                        </>
                      ) : (
                        <>
                          <Section title="On-camera">{onCamera.map(row)}</Section>
                          <Section title="Crew">{crew.map(row)}</Section>
                          {catalog.sensitiveAllowed ? (
                            sensitive.length > 0 ? <Section title="Sensitive attributes">
                              <Text variant="footnote" tone="muted" className="pb-2">These preferences affect the order of your role’s deck. Castly logs their use.</Text>
                              {sensitive.map(row)}
                            </Section> : null
                          ) : <SensitiveNote />}
                        </>
                      )
                    ) : null}
                  </View>
                </SkeletonHandoff>
              )}
            </PanelBody>
          </View>
          <FilterSheet editor={editor} onClose={() => setEditorId(null)} />
        </View>
      </SafeAreaProvider>
    </Modal>
  )
}

/**
 * The panel's frame, as designed: "Filters" in the serif with a round close, the Basic / Advanced
 * underline tabs, the list, and the footer with the live count, Clear all and Show.
 */
function PanelBody({ tab, onTab, onClose, countLabel, showLabel, notices, canApply, onClear, onApply, children }: {
  tab: Tab
  onTab: (tab: Tab) => void
  onClose: () => void
  countLabel: string | null
  showLabel: string
  notices: ReactNode
  canApply: boolean
  onClear: () => void
  onApply: () => void
  children: ReactNode
}) {
  const insets = useSafeAreaInsets()
  const { color } = useTokens()
  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center justify-between" style={{ paddingTop: 18, paddingHorizontal: 20 }}>
        {/* Design: 31 on its natural line, tracked -0.78. */}
        <RNText accessibilityRole="header" maxFontSizeMultiplier={1.3}
          style={{ color: color.text, fontFamily: fontFamily.display, ...displayLine(31), letterSpacing: -0.47 }}>
          Filters
        </RNText>
        <Pressable accessibilityRole="button" accessibilityLabel="Close filters" onPress={onClose} hitSlop={4}
          className="border-border items-center justify-center rounded-pill border active:opacity-70"
          // 44 plus the 1px border outside it, as the canvas renders it.
          style={{ width: 46, height: 46 }}>
          <Icon name="close" size={18} />
        </Pressable>
      </View>
      <View accessibilityRole="tablist" className="border-border flex-row border-b" style={{ marginTop: 14, marginHorizontal: 20 }}>
        {tabs.map((name) => {
          const selected = tab === name
          return (
            <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => onTab(name)}
              className="flex-1 items-center justify-center active:opacity-70"
              style={{ height: 44, borderBottomWidth: 2, borderBottomColor: selected ? color.text : "transparent" }}>
              <RNText maxFontSizeMultiplier={1.4} style={{
                color: selected ? color.text : color.textMuted,
                fontFamily: selected ? fontFamily.bodySemibold : fontFamily.bodyMedium,
                fontSize: 15, lineHeight: 18,
              }}>
                {name}
              </RNText>
            </Pressable>
          )
        })}
      </View>
      <ScrollView key={tab} className="flex-1" keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: 18, paddingHorizontal: 20, paddingBottom: 24, gap: 16 }}>
        {children}
      </ScrollView>
      <View style={{ borderTopWidth: 1, borderTopColor: color.surfaceMuted, paddingTop: 14, paddingHorizontal: 20,
        paddingBottom: Math.max(insets.bottom - 10, 24), gap: 12 }}>
        {notices}
        {countLabel ? (
          // Design: 600 13px caps, 1px tracking.
          <Text variant="caption" accessibilityLiveRegion="polite" testID="filter-count"
            className="tracking-[1px]" style={{ fontSize: 13, lineHeight: 16 }}>
            {countLabel}
          </Text>
        ) : null}
        <View className="flex-row" style={{ gap: 10 }}>
          <Pressable accessibilityRole="button" onPress={onClear}
            className="border-text items-center justify-center rounded-pill border-[1.5px] active:opacity-70"
            style={{ height: 54, paddingHorizontal: 22 }}>
            <RNText maxFontSizeMultiplier={1.3} style={{ color: color.text, fontFamily: fontFamily.bodySemibold, fontSize: 15, lineHeight: 18 }}>
              Clear all
            </RNText>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: !canApply }} disabled={!canApply} onPress={onApply}
            className="bg-inverse flex-1 items-center justify-center rounded-pill active:opacity-80"
            style={{ height: 54, opacity: canApply ? 1 : 0.5 }}>
            <RNText maxFontSizeMultiplier={1.3} style={{ color: color.onInverse, fontFamily: fontFamily.bodySemibold, fontSize: 16, lineHeight: 20 }}>
              {showLabel}
            </RNText>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  )
}
