import { useMutation, useQuery } from "@tanstack/react-query"
import {
  projectDetailSchema,
  roleFormOptionsSchema,
  type Role,
  type RoleFormOptions,
  type RoleRequirements,
} from "@workspace/schema"
import { fontFamily } from "@workspace/ui-tokens"
import { router, useLocalSearchParams } from "expo-router"
import { useCallback, useState } from "react"
import { Pressable, Text as RNText, TextInput, View, useWindowDimensions } from "react-native"

import { errorMessage } from "@/auth/session-provider"
import { cacheProjectDetail } from "@/booker/project-cache"
import { Button } from "@/components/ui/button"
import { DateField } from "@/components/ui/date-field"
import { Icon, type IconName } from "@/components/ui/icon"
import { PressableScale } from "@/components/ui/pressable-scale"
import { Screen } from "@/components/ui/screen"
import { ErrorState, InlineError, LoadingState } from "@/components/ui/states"
import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"
import { cn } from "@/lib/cn"
import { haptics } from "@/lib/haptics"
import { RangeSlider } from "@/projects/range-slider"
import { SHEET_EDGES, SheetHeader } from "@/projects/sheet"
import { dateRange, Kicker, nairaCompact } from "@/projects/ui"
import { trpcQuery } from "@/trpc/query-client"

const BRIEF_MAX = 5000
const NAME_MAX = 120
const GUTTER = 20
const TILE_GAP = 8
const TILES_PER_ROW = 4

/** The day-rate slider moves in ₦10k steps up to ₦1m; its far end means "no maximum". */
const RATE_STEP = 10_000
const RATE_TOP = 1_000_000

const categoryIcons: Record<string, IconName> = {
  actors: "mask",
  models: "camera",
  dancers: "dance",
  "makeup-and-hair": "brush",
  "photographers-cinematographers": "aperture",
  voice: "mic",
}

/** "Makeup & hair" → "Makeup": a tile has room for one word; the full name is its accessible label. */
const tileLabel = (name: string) => name.split(/\s*(?:&|,|\band\b)\s*/)[0] ?? name

function rateText(min: number | null, max: number | null) {
  if (min !== null && max !== null) return `${nairaCompact(min)} – ${nairaCompact(max)}`
  if (min !== null) return `From ${nairaCompact(min)}`
  if (max !== null) return `Up to ${nairaCompact(max)}`
  return "Any"
}

export default function RoleFormScreen() {
  const { projectId, roleId } = useLocalSearchParams<{ projectId: string; roleId?: string }>()
  const optionsQuery = useQuery(
    trpcQuery.role.formOptions.queryOptions(undefined, { select: roleFormOptionsSchema.parse }),
  )
  const projectQuery = useQuery(
    trpcQuery.project.get.queryOptions({ projectId }, { select: projectDetailSchema.parse }),
  )

  const options = optionsQuery.data
  const project = projectQuery.data
  if (options && project) {
    return (
      <RoleForm
        projectId={projectId}
        projectName={project.name}
        roleId={roleId}
        options={options}
        role={roleId ? project.roles.find((r) => r.id === roleId) : undefined}
      />
    )
  }
  const header = <SheetHeader title={roleId ? "Edit role" : "New role"} />
  const loadError = optionsQuery.error ?? projectQuery.error
  if (loadError) {
    return (
      <Screen edges={SHEET_EDGES} header={header} contentClassName="justify-center">
        <ErrorState message={errorMessage(loadError, "Could not load the role form")} />
      </Screen>
    )
  }
  return <LoadingState screen label="Loading role form" />
}

function CategoryTile({
  name,
  slug,
  selected,
  width,
  onPress,
}: {
  name: string
  slug: string
  selected: boolean
  width: number
  onPress: () => void
}) {
  return (
    <PressableScale
      haptic="selection"
      accessibilityRole="radio"
      accessibilityLabel={name}
      accessibilityState={{ selected }}
      onPress={onPress}
      testID={`role-category-${slug}`}
      className={cn(
        "items-center justify-center border",
        selected ? "bg-inverse border-inverse" : "bg-surface border-border",
      )}
      style={{ width, height: 74, borderRadius: 14, gap: 6 }}
    >
      <Icon name={categoryIcons[slug] ?? "person"} size={22} tone={selected ? "onInverse" : "text"} />
      <RNText
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        maxFontSizeMultiplier={1.2}
        className={selected ? "text-onInverse" : "text-text"}
        style={{ fontFamily: fontFamily.bodySemibold, fontSize: 13, lineHeight: 16, paddingHorizontal: 4 }}
      >
        {tileLabel(name)}
      </RNText>
    </PressableScale>
  )
}

/**
 * The role sheet (canvas "Add role — brief"): name, category, the brief, then the shoot window
 * and day rate. Fields start from the saved role once, at mount: a background refetch of the
 * project never overwrites what the booker is typing.
 */
function RoleForm({
  projectId,
  projectName,
  roleId,
  options,
  role,
}: {
  projectId: string
  projectName: string
  roleId: string | undefined
  options: RoleFormOptions
  role: Role | undefined
}) {
  const editing = !!roleId
  const { color } = useTokens()
  const { width: screenWidth } = useWindowDimensions()
  const [name, setName] = useState(role?.name ?? "")
  const [brief, setBrief] = useState(role?.brief ?? "")
  const [categoryId, setCategoryId] = useState<string | null>(role?.categoryId ?? null)
  const [startsOn, setStartsOn] = useState<string | null>(role?.shootStartsOn ?? null)
  const [endsOn, setEndsOn] = useState<string | null>(role?.shootEndsOn ?? null)
  const [datesOpen, setDatesOpen] = useState(false)
  // Requirements are edited with filters; keep whatever the role already has.
  const [requirements] = useState<RoleRequirements>(role?.requirements ?? {})
  const [error, setError] = useState<string | null>(null)

  // A saved rate beyond ₦1m stretches the track, so opening the sheet never loses it.
  const [steps] = useState(() => {
    const highest = Math.max(role?.rateMin ?? 0, role?.rateMax ?? 0)
    return highest < RATE_TOP ? RATE_TOP / RATE_STEP : Math.ceil(highest / RATE_STEP) + 1
  })
  const [rate, setRate] = useState(() => ({
    low: role?.rateMin ? Math.min(steps, Math.round(role.rateMin / RATE_STEP)) : 0,
    high: role?.rateMax != null ? Math.min(steps, Math.round(role.rateMax / RATE_STEP)) : steps,
    // Untouched, the saved amounts go back as they were, not rounded to the slider's steps.
    touched: false,
  }))
  const onRateChange = useCallback((low: number, high: number) => setRate({ low, high, touched: true }), [])
  const rateMin = rate.touched ? (rate.low === 0 ? null : rate.low * RATE_STEP) : (role?.rateMin ?? null)
  const rateMax = rate.touched ? (rate.high === steps ? null : rate.high * RATE_STEP) : (role?.rateMax ?? null)
  const describeRate = useCallback(
    (position: number) => (position === 0 ? "No minimum" : position === steps ? "No maximum" : nairaCompact(position * RATE_STEP)),
    [steps],
  )

  const createRole = useMutation(trpcQuery.role.create.mutationOptions({ onSuccess: cacheProjectDetail }))
  const updateRole = useMutation(trpcQuery.role.update.mutationOptions({ onSuccess: cacheProjectDetail }))
  const pending = createRole.isPending || updateRole.isPending

  const dateError = startsOn && endsOn && endsOn < startsOn ? "The shoot can't end before it starts" : null
  const canSave = name.trim().length > 0 && !dateError && !pending
  const tileWidth = (screenWidth - GUTTER * 2 - TILE_GAP * (TILES_PER_ROW - 1)) / TILES_PER_ROW
  const window = dateRange(startsOn, endsOn)

  async function save() {
    if (!canSave) return
    setError(null)
    const fields = {
      name: name.trim(),
      brief: brief.trim() || null,
      categoryId,
      shootStartsOn: startsOn,
      shootEndsOn: endsOn,
      rateMin,
      rateMax,
      requirements,
    }
    try {
      if (roleId) await updateRole.mutateAsync({ roleId, ...fields })
      else await createRole.mutateAsync({ projectId, ...fields })
      haptics.success()
      router.back()
    } catch (caught) {
      haptics.error()
      setError(errorMessage(caught, "Could not save the role"))
    }
  }

  const card = "bg-surface border-border border"
  return (
    <Screen
      scroll
      edges={SHEET_EDGES}
      header={<SheetHeader title={editing ? "Edit role" : "New role"} canSave={canSave} onSave={save} />}
      footerDivider
      footer={
        <View className="gap-3 pb-1">
          {error ? <InlineError message={error} /> : null}
          <Button
            label="Save role"
            variant="inverse"
            loading={pending}
            disabled={!name.trim() || !!dateError}
            onPress={save}
            testID="role-save"
          />
        </View>
      }
      contentClassName="pt-1.5"
    >
      <View style={{ gap: 18 }}>
        <View style={{ gap: 4 }}>
          <Kicker size={11}>{`Role · ${projectName}`}</Kicker>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="e.g. Lead actress, Yoruba-speaking"
            placeholderTextColor={color.textMuted}
            autoFocus={!editing}
            maxLength={NAME_MAX}
            returnKeyType="next"
            accessibilityLabel="Role name"
            testID="role-name"
            maxFontSizeMultiplier={1.4}
            style={{
              fontFamily: fontFamily.bodySemibold,
              fontSize: 21,
              letterSpacing: -0.4,
              color: color.text,
              paddingTop: 4,
              paddingBottom: 10,
              borderBottomWidth: 1.5,
              borderBottomColor: color.text,
            }}
          />
        </View>

        <View className="flex-row flex-wrap" style={{ gap: TILE_GAP }} accessibilityRole="radiogroup" accessibilityLabel="Category">
          {options.categories.map((category) => (
            <CategoryTile
              key={category.id}
              name={category.name}
              slug={category.slug}
              width={tileWidth}
              selected={categoryId === category.id}
              onPress={() => setCategoryId(categoryId === category.id ? null : category.id)}
            />
          ))}
        </View>

        <View className={card} style={{ borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, gap: 6 }}>
          <View className="flex-row items-center justify-between">
            <Kicker size={11}>Brief</Kicker>
            <Kicker size={10} tracking={0.5}>{`${brief.length} / ${BRIEF_MAX}`}</Kicker>
          </View>
          <TextInput
            value={brief}
            onChangeText={setBrief}
            placeholder="Who is this character, what does the shoot involve, what matters most?"
            placeholderTextColor={color.textMuted}
            multiline
            maxLength={BRIEF_MAX}
            accessibilityLabel="Brief"
            accessibilityHint="A brief unlocks sensitive filters for this role."
            testID="role-brief"
            style={{
              fontFamily: fontFamily.body,
              fontSize: 15,
              lineHeight: 22,
              color: color.text,
              minHeight: 88,
              padding: 0,
              textAlignVertical: "top",
            }}
          />
          <View className="flex-row items-center" style={{ gap: 6 }} importantForAccessibility="no-hide-descendants">
            <Icon name="lock" size={14} tone="textMuted" />
            <Text variant="footnote" tone="muted" style={{ fontSize: 12 }}>
              A brief unlocks sensitive filters for this role.
            </Text>
          </View>
        </View>

        <View className={card} style={{ borderRadius: 14 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Shoot window, ${window ?? "not set"}`}
            accessibilityState={{ expanded: datesOpen }}
            onPress={() => setDatesOpen((open) => !open)}
            testID="role-shoot-window"
            className="border-border flex-row items-center border-b active:opacity-60"
            style={{ minHeight: 52, paddingHorizontal: 14, gap: 12 }}
          >
            <Text variant="body" className="flex-1" style={{ fontSize: 15 }}>
              Shoot window
            </Text>
            <Text variant="body-strong" tone={window ? "default" : "muted"} style={{ fontSize: 15 }}>
              {window ?? "Add dates"}
            </Text>
            <Icon name={datesOpen ? "chevron-up" : "chevron-down"} size={16} tone="textMuted" />
          </Pressable>
          {datesOpen ? (
            <View className="border-border border-b" style={{ padding: 14, gap: 14 }}>
              <DateField label="Starts" value={startsOn} onChange={setStartsOn} />
              <DateField label="Ends" value={endsOn} onChange={setEndsOn} minimumDate={startsOn} />
              {dateError ? <InlineError message={dateError} /> : null}
            </View>
          ) : dateError ? (
            <View className="border-border border-b" style={{ padding: 14 }}>
              <InlineError message={dateError} />
            </View>
          ) : null}
          <View style={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 14, gap: 10 }}>
            <View className="flex-row items-center" style={{ gap: 12 }}>
              <Text variant="body" className="flex-1" style={{ fontSize: 15 }}>
                Day rate
              </Text>
              <Text variant="body-strong" tone={rateMin === null && rateMax === null ? "muted" : "default"} style={{ fontSize: 15 }}>
                {rateText(rateMin, rateMax)}
              </Text>
            </View>
            <RangeSlider
              steps={steps}
              low={rate.low}
              high={rate.high}
              onChange={onRateChange}
              describe={describeRate}
              label="Day rate"
              testID="role-rate"
            />
          </View>
        </View>
      </View>
    </Screen>
  )
}
