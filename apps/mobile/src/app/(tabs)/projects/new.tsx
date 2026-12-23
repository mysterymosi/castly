import { useMutation, useQuery } from "@tanstack/react-query"
import {
  bookerProfileStateSchema,
  projectTypeLabels,
  projectTypes,
  type ProjectType,
} from "@workspace/schema"
import { fontFamily } from "@workspace/ui-tokens"
import { router } from "expo-router"
import { useMemo, useState } from "react"
import { Pressable, TextInput, View } from "react-native"

import { errorMessage } from "@/auth/session-provider"
import { cacheProjectDetail } from "@/booker/project-cache"
import { Button } from "@/components/ui/button"
import { GlassFill } from "@/components/ui/glass"
import { Icon } from "@/components/ui/icon"
import { Screen } from "@/components/ui/screen"
import { InlineError } from "@/components/ui/states"
import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"
import { cn } from "@/lib/cn"
import { haptics } from "@/lib/haptics"
import { SHEET_EDGES, SheetHeader } from "@/projects/sheet"
import { Kicker } from "@/projects/ui"
import { trpcQuery } from "@/trpc/query-client"

const NAME_MAX = 120

/** A 44pt type choice: glass with a plus until picked, then ink with an X. One tap again clears it. */
function TypeChip({
  type,
  selected,
  onPress,
}: {
  type: ProjectType
  selected: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={projectTypeLabels[type]}
      onPress={onPress}
      testID={`project-type-${type}`}
      className={cn(
        "h-11 flex-row items-center justify-center rounded-pill border px-4 active:opacity-70",
        selected ? "bg-inverse border-inverse" : "border-text/20",
      )}
      style={{ gap: 6 }}
    >
      {selected ? null : <GlassFill />}
      <Text variant="label" tone={selected ? "onInverse" : "default"} numberOfLines={1}>
        {projectTypeLabels[type]}
      </Text>
      <Icon name={selected ? "close" : "plus"} size={14} tone={selected ? "onInverse" : "text"} />
    </Pressable>
  )
}

/**
 * The quick create sheet: a name and, if wanted, a type. Roles, briefs and shoot dates come next,
 * on the project itself.
 */
export default function NewProjectScreen() {
  const { color } = useTokens()
  const [name, setName] = useState("")
  const [type, setType] = useState<ProjectType | null>(null)
  const [error, setError] = useState<string | null>(null)
  const createProject = useMutation(
    trpcQuery.project.create.mutationOptions({ onSuccess: cacheProjectDetail }),
  )
  const pending = createProject.isPending
  const profileQuery = useQuery(
    trpcQuery.booker.getProfile.queryOptions(undefined, { select: bookerProfileStateSchema.parse }),
  )

  // The booker's usual types lead, the rest follow in their set order.
  const usual = useMemo(() => profileQuery.data?.profile?.typicalProjectTypes ?? [], [profileQuery.data])
  const ordered = useMemo(
    () => [...usual, ...projectTypes.filter((t) => !usual.includes(t))],
    [usual],
  )
  const canCreate = !!name.trim() && !pending

  async function create() {
    if (!canCreate) return
    setError(null)
    try {
      const project = await createProject.mutateAsync({ name: name.trim(), type })
      haptics.success()
      // Swap the sheet for the new project's page; back returns to the list.
      router.dismiss()
      router.push({ pathname: "/projects/[projectId]", params: { projectId: project.id } })
    } catch (caught) {
      haptics.error()
      setError(errorMessage(caught, "Could not create the project"))
    }
  }

  return (
    <Screen
      scroll
      edges={SHEET_EDGES}
      header={<SheetHeader title="New project" closeIcon />}
      footerDivider
      footer={
        <View className="gap-3 pb-1">
          {error ? <InlineError message={error} /> : null}
          <Button
            label="Create project"
            variant="inverse"
            loading={pending}
            disabled={!name.trim()}
            onPress={create}
            testID="project-save"
          />
        </View>
      }
      contentClassName="pt-1.5"
    >
      <View style={{ gap: 22 }}>
        <View style={{ gap: 4 }}>
          <Kicker size={11}>Project name</Kicker>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="e.g. Bank commercial — March"
            placeholderTextColor={color.textMuted}
            autoFocus
            maxLength={NAME_MAX}
            returnKeyType="done"
            onSubmitEditing={create}
            accessibilityLabel="Project name"
            testID="project-name"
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

        <View style={{ gap: 10 }}>
          <View className="flex-row items-baseline justify-between">
            <Kicker size={11}>Type · optional</Kicker>
            {usual.length > 0 ? (
              <Text variant="footnote" tone="muted">
                Your usual first
              </Text>
            ) : null}
          </View>
          <View className="flex-row flex-wrap" style={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel="Project type">
            {ordered.map((value) => (
              <TypeChip
                key={value}
                type={value}
                selected={type === value}
                onPress={() => setType(type === value ? null : value)}
              />
            ))}
          </View>
        </View>

        <View className="flex-row items-center" style={{ gap: 8 }}>
          <Icon name="note" size={15} tone="textMuted" />
          <Text variant="footnote" tone="muted" className="flex-1">
            Roles, briefs and shoot dates come next, on the project.
          </Text>
        </View>
      </View>
    </Screen>
  )
}
