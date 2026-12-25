import { useQuery } from "@tanstack/react-query"
import {
  bookerProfileStateSchema,
  type BookerProfileState,
  type BookerVertical,
  type ProjectType,
} from "@workspace/schema"
import { router } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { FadeInRight, FadeOutLeft } from "react-native-reanimated"

import { errorMessage } from "@/auth/session-provider"
import {
  CityPicker,
  CompanyInput,
  orderedProjectTypes,
  ProjectTypesPicker,
  useSaveBookerProfile,
  VerticalPicker,
} from "@/booker/profile-fields"
import { AnimatedView } from "@/components/ui/animated"
import { NextBar } from "@/components/ui/next-bar"
import { Screen } from "@/components/ui/screen"
import { ScreenHeader } from "@/components/ui/screen-header"
import { ErrorState, InlineError, LoadingState } from "@/components/ui/states"
import { StepProgress } from "@/components/ui/step-progress"
import { Text } from "@/components/ui/text"
import { haptics } from "@/lib/haptics"
import { modeHome } from "@/mode/active-mode"
import { trpcQuery } from "@/trpc/query-client"

const steps = ["vertical", "company", "city", "projects"] as const
type Step = (typeof steps)[number]

/** Back to whatever opened setup; straight after sign-up nothing did, so on to the deck. */
function leave() {
  if (router.canGoBack()) router.back()
  else router.replace(modeHome.booker)
}

function StepTitle({ title, body }: { title: string; body: string }) {
  return (
    <View className="gap-2">
      <Text variant="display-sm">{title}</Text>
      <Text variant="body" tone="muted">
        {body}
      </Text>
    </View>
  )
}

/**
 * PRD §6.2 booker profiling, at onboarding: what you do, company, location, typical project
 * types, one step each. Later edits are one field at a time, from the Profile tab
 * (`booker-profile/[field]`).
 */
export default function BookerSetupScreen() {
  const profileQuery = useQuery(
    trpcQuery.booker.getProfile.queryOptions(undefined, { select: bookerProfileStateSchema.parse }),
  )

  if (profileQuery.data) return <BookerSetupForm state={profileQuery.data} />
  if (profileQuery.error) {
    return (
      <Screen edges={["top", "bottom"]} contentClassName="justify-center">
        <ErrorState
          message={errorMessage(profileQuery.error, "Could not load your booker profile")}
          onRetry={() => void profileQuery.refetch()}
        />
      </Screen>
    )
  }
  return <LoadingState screen />
}

/**
 * Fields start from the saved profile once, at mount: a background refetch of the profile never
 * overwrites what the booker is typing.
 */
function BookerSetupForm({ state }: { state: BookerProfileState }) {
  const saved = state.profile
  const [stepIndex, setStepIndex] = useState(0)
  const [vertical, setVertical] = useState<BookerVertical | null>(saved?.vertical ?? null)
  const [companyName, setCompanyName] = useState(saved?.companyName ?? "")
  const [cityId, setCityId] = useState(saved?.cityId ?? "")
  const [types, setTypes] = useState<ProjectType[]>(saved?.typicalProjectTypes ?? [])
  const [error, setError] = useState<string | null>(null)
  const updateProfile = useSaveBookerProfile()
  const pending = updateProfile.isPending

  const step: Step = steps[stepIndex]!
  const editing = state.profile !== null
  const canContinue: Record<Step, boolean> = {
    vertical: vertical !== null,
    company: true,
    city: cityId.length > 0,
    projects: types.length > 0,
  }

  function back() {
    setError(null)
    if (stepIndex === 0) leave()
    else setStepIndex((i) => i - 1)
  }

  function next() {
    if (!canContinue[step]) return
    setStepIndex((i) => Math.min(i + 1, steps.length - 1))
  }

  async function save() {
    if (!vertical || !canContinue.projects) return
    setError(null)
    try {
      await updateProfile.save({
        vertical,
        companyName: companyName.trim() || null,
        cityId,
        typicalProjectTypes: orderedProjectTypes(types),
      })
      haptics.success()
      leave()
    } catch (caught) {
      haptics.error()
      setError(errorMessage(caught, "Could not save your booker profile"))
    }
  }

  const last = step === "projects"

  return (
    <Screen
      scroll
      header={
        <View className="gap-1 pb-2">
          <ScreenHeader
            onBack={back}
            backIcon={stepIndex === 0 ? "close" : "chevron-left"}
            backLabel={stepIndex === 0 ? "Close booker setup" : "Previous step"}
          />
          <StepProgress step={stepIndex + 1} total={steps.length} flow="Booker profile" className="mx-5" />
        </View>
      }
      footer={
        <View className="gap-3 pb-1">
          {error ? <InlineError message={error} /> : null}
          <NextBar
            onNext={last ? save : next}
            disabled={!canContinue[step]}
            loading={pending}
            label={last ? (editing ? "Save changes" : "Finish setup") : "Continue"}
            note={
              step === "vertical"
                ? "Takes about a minute."
                : step === "company"
                  ? "Optional"
                  : step === "projects" && types.length > 0
                    ? `${types.length} selected`
                    : undefined
            }
            noteIcon={step === "vertical" ? "clock" : step === "company" ? "briefcase" : "check"}
          />
        </View>
      }
      contentClassName="pt-4"
      footerDivider
    >
      <AnimatedView
        key={step}
        entering={FadeInRight.duration(220)}
        exiting={FadeOutLeft.duration(160)}
        className="gap-7"
      >
        {step === "vertical" ? (
          <>
            <StepTitle
              title="What kind of work do you do?"
              body="We use this to decide which talent you see first. You can change it later."
            />
            <VerticalPicker value={vertical} onChange={setVertical} />
          </>
        ) : null}

        {step === "company" ? (
          <>
            <StepTitle
              title="Who do you work with?"
              body="Your company, agency or production house. Leave it blank if you work independently."
            />
            <CompanyInput value={companyName} onChange={setCompanyName} onSubmit={next} />
          </>
        ) : null}

        {step === "city" ? (
          <>
            <StepTitle title="Where are you based?" body="Talent near where you shoot comes first." />
            <CityPicker cities={state.cities} value={cityId} onChange={setCityId} />
          </>
        ) : null}

        {step === "projects" ? (
          <>
            <StepTitle
              title="What do you usually cast for?"
              body="Pick all that apply. Tap again to remove one."
            />
            <ProjectTypesPicker value={types} onChange={setTypes} />
          </>
        ) : null}
      </AnimatedView>
    </Screen>
  )
}
