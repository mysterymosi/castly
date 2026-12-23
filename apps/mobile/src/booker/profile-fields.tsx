import { useMutation } from "@tanstack/react-query"
import {
  bookerVerticalLabels,
  bookerVerticals,
  projectTypeLabels,
  projectTypes,
  type BookerProfile,
  type BookerProfileState,
  type BookerVertical,
  type ProjectType,
} from "@workspace/schema"
import { View } from "react-native"

import { Chip } from "@/components/ui/chip"
import { TextField } from "@/components/ui/text-field"
import { queryClient, trpcQuery } from "@/trpc/query-client"

/**
 * The booker profile's four fields, shared by onboarding (`booker-setup`, one step each) and the
 * Profile tab's editors (`booker-profile/[field]`, one sheet each).
 */
export const COMPANY_MAX = 120

export function VerticalPicker({
  value,
  onChange,
}: {
  value: BookerVertical | null
  onChange: (value: BookerVertical) => void
}) {
  return (
    <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
      {bookerVerticals.map((vertical) => (
        <Chip
          size="lg"
          key={vertical}
          label={bookerVerticalLabels[vertical]}
          selected={value === vertical}
          accessibilityRole="radio"
          accessibilityState={{ selected: value === vertical }}
          onPress={() => onChange(vertical)}
        />
      ))}
    </View>
  )
}

export function CompanyInput({
  value,
  onChange,
  onSubmit,
  returnKey = "next",
}: {
  value: string
  onChange: (value: string) => void
  onSubmit?: () => void
  /** "next" in onboarding (Return moves on), "done" in its own sheet (Return saves). */
  returnKey?: "next" | "done"
}) {
  return (
    <TextField
      label="Company (optional)"
      value={value}
      onChangeText={onChange}
      placeholder="e.g. Lagoon Pictures"
      autoComplete="organization"
      textContentType="organizationName"
      autoFocus
      maxLength={COMPANY_MAX}
      returnKeyType={returnKey}
      onSubmitEditing={onSubmit}
    />
  )
}

export function CityPicker({
  cities,
  value,
  onChange,
}: {
  cities: BookerProfileState["cities"]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
      {cities.map((c) => (
        <Chip
          size="lg"
          key={c.id}
          label={c.name}
          icon="location"
          selected={value === c.id}
          accessibilityRole="radio"
          accessibilityState={{ selected: value === c.id }}
          onPress={() => onChange(c.id)}
        />
      ))}
    </View>
  )
}

export function ProjectTypesPicker({
  value,
  onChange,
}: {
  value: ProjectType[]
  onChange: (value: ProjectType[]) => void
}) {
  function toggle(type: ProjectType) {
    onChange(
      value.includes(type) ? value.filter((t) => t !== type) : [...value, type]
    )
  }
  return (
    <View className="flex-row flex-wrap gap-2">
      {projectTypes.map((type) => (
        <Chip
          size="lg"
          key={type}
          label={projectTypeLabels[type]}
          selected={value.includes(type)}
          onPress={() => toggle(type)}
        />
      ))}
    </View>
  )
}

export type BookerProfileFields = {
  vertical: BookerVertical
  companyName: string | null
  cityId: string
  typicalProjectTypes: ProjectType[]
}

/** The saved profile as the update's input, so an editor can change one field and send the rest. */
export function profileFields(
  profile: BookerProfile
): BookerProfileFields | null {
  if (!profile.cityId) return null
  return {
    vertical: profile.vertical,
    companyName: profile.companyName,
    cityId: profile.cityId,
    typicalProjectTypes: profile.typicalProjectTypes,
  }
}

/** Saves the whole profile (the update is a full replace) and writes the result into the cache. */
export function useSaveBookerProfile(): {
  save: (input: BookerProfileFields) => Promise<void>
  isPending: boolean
} {
  const mutation = useMutation(
    trpcQuery.booker.updateProfile.mutationOptions({
      onSuccess: (data) =>
        queryClient.setQueryData(trpcQuery.booker.getProfile.queryKey(), data),
    })
  )
  return {
    save: async (input) => {
      await mutation.mutateAsync(input)
    },
    isPending: mutation.isPending,
  }
}

/** Keeps the on-screen order rather than tap order. */
export function orderedProjectTypes(types: ProjectType[]) {
  return projectTypes.filter((t) => types.includes(t))
}
