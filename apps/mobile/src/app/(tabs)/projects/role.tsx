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
import { Pressable, TextInput, View } from "react-native"

import { errorMessage } from "@/auth/session-provider"
import { cacheProjectDetail } from "@/booker/project-cache"
import { Button } from "@/components/ui/button"
import { DateField } from "@/components/ui/date-field"
import { Icon } from "@/components/ui/icon"
import { Screen } from "@/components/ui/screen"
import { ErrorState, InlineError, LoadingState } from "@/components/ui/states"
import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"
import { haptics } from "@/lib/haptics"
import { RangeSlider } from "@/projects/range-slider"
import { ChoiceChip, SHEET_EDGES, SheetHeader, sheetNameStyle } from "@/projects/sheet"
import { dateRange, Kicker, nairaCompact } from "@/projects/ui"
import { trpcQuery } from "@/trpc/query-client"

const BRIEF_MAX = 5000
const NAME_MAX = 120

/** The day-rate slider moves in ₦10k steps up to ₦1m; its far end means "no maximum". */
const RATE_STEP = 10_000
const RATE_TOP = 1_000_000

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
  const header = <SheetHeader title={roleId ? "Edit role" : "New role"} closeIcon />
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

/**
 * The role sheet, laid out like the new-project one: name, category, location, the brief, then the
 * shoot window and day rate. Fields start from the saved role once, at mount: a background refetch of the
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
  const [name, setName] = useState(role?.name ?? "")
  const [brief, setBrief] = useState(role?.brief ?? "")
  const [categoryId, setCategoryId] = useState<string | null>(role?.categoryId ?? null)
  const [cityId, setCityId] = useState<string | null>(role?.cityId ?? null)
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
  const window = dateRange(startsOn, endsOn)

  async function save() {
    if (!canSave) return
    setError(null)
    const fields = {
      name: name.trim(),
      brief: brief.trim() || null,
      categoryId,
      cityId,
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

  return (
    <Screen
      scroll
      edges={SHEET_EDGES}
      header={<SheetHeader title={editing ? "Edit role" : "New role"} closeIcon />}
      footerDivider
      footer={
        <View className="gap-3 pb-1">
          {error ? <InlineError message={error} /> : null}
          <Button
            label={editing ? "Save role" : "Add role"}
            loading={pending}
            disabled={!name.trim() || !!dateError}
            onPress={save}
            testID="role-save"
          />
        </View>
      }
      contentClassName="pt-1.5"
    >
      <View style={{ gap: 22 }}>
        <View style={{ gap: 4 }}>
          <Kicker size={11}>Role name</Kicker>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="e.g. Lead actress"
            placeholderTextColor={color.textMuted}
            autoFocus={!editing}
            maxLength={NAME_MAX}
            returnKeyType="done"
            accessibilityLabel="Role name"
            testID="role-name"
            maxFontSizeMultiplier={1.4}
            style={sheetNameStyle(color.text)}
          />
          <Text variant="footnote" tone="muted" numberOfLines={1} className="pt-1">
            In {projectName}
          </Text>
        </View>

        <View style={{ gap: 10 }}>
          <Kicker size={11}>Category · optional</Kicker>
          <View className="flex-row flex-wrap" style={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel="Category">
            {options.categories.map((category) => (
              <ChoiceChip
                key={category.id}
                label={category.name}
                testID={`role-category-${category.slug}`}
                selected={categoryId === category.id}
                onPress={() => {
                  haptics.selection()
                  setCategoryId(categoryId === category.id ? null : category.id)
                }}
              />
            ))}
          </View>
        </View>

        <View style={{ gap: 10 }}>
          <Kicker size={11}>Location · optional</Kicker>
          <View className="flex-row flex-wrap" style={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel="Location">
            {options.cities.map((city) => (
              <ChoiceChip
                key={city.id}
                label={city.name}
                testID={`role-city-${city.slug}`}
                selected={cityId === city.id}
                onPress={() => {
                  haptics.selection()
                  setCityId(cityId === city.id ? null : city.id)
                }}
              />
            ))}
          </View>
        </View>

        <View style={{ gap: 6 }}>
          <View className="flex-row items-baseline justify-between">
            <Kicker size={11}>Brief · optional</Kicker>
            {brief.length > 0 ? (
              <Text variant="footnote" tone="muted" className="tabular-nums">
                {brief.length} / {BRIEF_MAX}
              </Text>
            ) : null}
          </View>
          <TextInput
            value={brief}
            onChangeText={setBrief}
            placeholder="The character, the shoot, what matters most"
            placeholderTextColor={color.textMuted}
            multiline
            maxLength={BRIEF_MAX}
            accessibilityLabel="Brief"
            accessibilityHint="A brief unlocks sensitive filters for this role."
            testID="role-brief"
            className="border-border border-b"
            style={{
              fontFamily: fontFamily.body,
              fontSize: 16,
              lineHeight: 23,
              color: color.text,
              minHeight: 72,
              paddingTop: 4,
              paddingBottom: 10,
              paddingHorizontal: 0,
              textAlignVertical: "top",
            }}
          />
          <View className="flex-row items-center pt-1" style={{ gap: 8 }} importantForAccessibility="no-hide-descendants">
            <Icon name="lock" size={15} tone="textMuted" />
            <Text variant="footnote" tone="muted" className="flex-1">
              A brief unlocks sensitive filters for this role.
            </Text>
          </View>
        </View>

        <View>
          <Kicker size={11}>Shoot and rate · optional</Kicker>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Shoot window, ${window ?? "not set"}`}
            accessibilityState={{ expanded: datesOpen }}
            onPress={() => setDatesOpen((open) => !open)}
            testID="role-shoot-window"
            className="border-border flex-row items-center border-b active:opacity-60"
            style={{ minHeight: 52, gap: 12 }}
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
            <View className="border-border border-b" style={{ paddingVertical: 14, gap: 14 }}>
              <DateField label="Starts" value={startsOn} onChange={setStartsOn} />
              <DateField label="Ends" value={endsOn} onChange={setEndsOn} minimumDate={startsOn} />
              {dateError ? <InlineError message={dateError} /> : null}
            </View>
          ) : dateError ? (
            <View className="border-border border-b" style={{ paddingVertical: 14 }}>
              <InlineError message={dateError} />
            </View>
          ) : null}
          <View style={{ paddingTop: 14, gap: 10 }}>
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
