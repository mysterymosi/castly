import { useQuery } from "@tanstack/react-query"
import {
  bookerProfileStateSchema,
  type BookerProfileState,
  type BookerVertical,
  type ProjectType,
} from "@workspace/schema"
import { router, useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { errorMessage } from "@/auth/session-provider"
import {
  CityPicker,
  CompanyInput,
  orderedProjectTypes,
  profileFields,
  ProjectTypesPicker,
  useSaveBookerProfile,
  VerticalPicker,
  type BookerProfileFields,
} from "@/booker/profile-fields"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { ErrorState, InlineError, LoadingState } from "@/components/ui/states"
import { Text } from "@/components/ui/text"
import { haptics } from "@/lib/haptics"
import { trpcQuery } from "@/trpc/query-client"

const fields = {
  vertical: {
    title: "Your work",
    body: "Decides which talent you see first.",
  },
  company: {
    title: "Company",
    body: "Your company, agency or production house. Leave it blank if you work independently.",
  },
  city: {
    title: "Based in",
    body: "Talent near where you shoot comes first.",
  },
  projects: {
    title: "Casts for",
    body: "Pick all that apply. Tap again to remove one.",
  },
} as const

type Field = keyof typeof fields

function isField(value: unknown): value is Field {
  return typeof value === "string" && value in fields
}

/**
 * One booker profile field in its own sheet, opened from its row on the Profile tab. Saves the
 * whole profile with only this field changed (the update is a full replace).
 */
export default function BookerProfileFieldSheet() {
  const { field } = useLocalSearchParams<{ field: string }>()
  const insets = useSafeAreaInsets()
  const profile = useQuery(
    trpcQuery.booker.getProfile.queryOptions(undefined, {
      select: bookerProfileStateSchema.parse,
    })
  )

  const saved = profile.data?.profile
    ? profileFields(profile.data.profile)
    : null

  let body
  if (!isField(field)) {
    body = <ErrorState message="That isn’t part of your booker profile." />
  } else if (profile.data && saved) {
    body = (
      <FieldEditor field={field} saved={saved} cities={profile.data.cities} />
    )
  } else if (profile.data) {
    // No finished profile to edit one field of: that is onboarding's job.
    body = (
      <View className="gap-4">
        <Text variant="body">Finish your booker profile first.</Text>
        <Button
          label="Set up booker profile"
          onPress={() => router.replace("/booker-setup")}
        />
      </View>
    )
  } else if (profile.error) {
    body = (
      <ErrorState
        message={errorMessage(
          profile.error,
          "Could not load your booker profile"
        )}
        onRetry={() => void profile.refetch()}
      />
    )
  } else {
    body = <LoadingState label="Loading your profile" />
  }

  return (
    <View
      className="bg-bg gap-5 px-5 pt-6"
      style={{ paddingBottom: Math.max(insets.bottom, 20) }}
    >
      <View className="flex-row items-start justify-between gap-4">
        <View className="flex-1 gap-1">
          <Text variant="title" accessibilityRole="header">
            {isField(field) ? fields[field].title : "Booker profile"}
          </Text>
          {isField(field) ? (
            <Text variant="body-sm" tone="muted">
              {fields[field].body}
            </Text>
          ) : null}
        </View>
        <IconButton
          icon="close"
          variant="muted"
          size={36}
          accessibilityLabel="Close"
          onPress={() => router.back()}
        />
      </View>
      {body}
    </View>
  )
}

function FieldEditor({
  field,
  saved,
  cities,
}: {
  field: Field
  saved: BookerProfileFields
  cities: BookerProfileState["cities"]
}) {
  // Starts from the saved profile once: a background refetch never overwrites the edit.
  const [vertical, setVertical] = useState<BookerVertical>(saved.vertical)
  const [companyName, setCompanyName] = useState(saved.companyName ?? "")
  const [cityId, setCityId] = useState(saved.cityId)
  const [types, setTypes] = useState<ProjectType[]>(saved.typicalProjectTypes)
  const [error, setError] = useState<string | null>(null)
  const save = useSaveBookerProfile()

  const next: BookerProfileFields = {
    ...saved,
    ...(field === "vertical" ? { vertical } : null),
    ...(field === "company"
      ? { companyName: companyName.trim() || null }
      : null),
    ...(field === "city" ? { cityId } : null),
    ...(field === "projects"
      ? { typicalProjectTypes: orderedProjectTypes(types) }
      : null),
  }
  const changed =
    next.vertical !== saved.vertical ||
    next.companyName !== saved.companyName ||
    next.cityId !== saved.cityId ||
    next.typicalProjectTypes.join() !==
      orderedProjectTypes(saved.typicalProjectTypes).join()
  const valid = next.typicalProjectTypes.length > 0 && next.cityId.length > 0

  async function submit() {
    if (!changed || !valid || save.isPending) return
    setError(null)
    try {
      await save.save(next)
      haptics.success()
      router.back()
    } catch (caught) {
      haptics.error()
      setError(errorMessage(caught, "Could not save your booker profile"))
    }
  }

  return (
    <View className="gap-5">
      {field === "vertical" ? (
        <VerticalPicker value={vertical} onChange={setVertical} />
      ) : null}
      {field === "company" ? (
        <CompanyInput
          value={companyName}
          onChange={setCompanyName}
          onSubmit={() => void submit()}
          returnKey="done"
        />
      ) : null}
      {field === "city" ? (
        <CityPicker cities={cities} value={cityId} onChange={setCityId} />
      ) : null}
      {field === "projects" ? (
        <ProjectTypesPicker value={types} onChange={setTypes} />
      ) : null}
      {error ? <InlineError message={error} /> : null}
      <Button
        label="Save"
        loading={save.isPending}
        disabled={!changed || !valid}
        onPress={() => void submit()}
      />
    </View>
  )
}
