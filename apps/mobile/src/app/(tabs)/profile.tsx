import { useQuery } from "@tanstack/react-query"
import {
  bookerProfileStateSchema,
  bookerVerticalLabels,
  projectTypeLabels,
  type BookerProfile,
} from "@workspace/schema"
import { router, type Href } from "expo-router"
import { Alert, ScrollView, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { errorMessage, useSession } from "@/auth/session-provider"
import { useSetBookerAvatar } from "@/booker/avatar"
import { EnableBooker } from "@/booker/booker-gate"
import { ProfilePhotoButton } from "@/booker/profile-photo-button"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { ListRow, ListSection } from "@/components/ui/list"
import { Skeleton, SkeletonHandoff, SkeletonLine } from "@/components/ui/skeleton"
import { ErrorState } from "@/components/ui/states"
import { Text } from "@/components/ui/text"
import { setPendingCrop } from "@/media/crop-queue"
import { pickImageAssets } from "@/media/upload"
import { ModeSwitcher, ModeTitle } from "@/mode/mode-title"
import { SettingsButton } from "@/settings/settings-button"
import { trpcQuery } from "@/trpc/query-client"

/**
 * The booker's profile tab (talent's is the studio): what they do, who for, where, and how far
 * they're verified, each editable. The mode switcher and the gear (Settings) sit together at the top right.
 */
export default function ProfileScreen() {
  const { me } = useSession()
  const insets = useSafeAreaInsets()
  const isBooker = me?.modes.includes("booker") === true
  const profile = useQuery(
    trpcQuery.booker.getProfile.queryOptions(undefined, {
      enabled: isBooker,
      select: bookerProfileStateSchema.parse,
    })
  )

  if (!me) return null
  // The tab only shows in booker mode, which needs booker on; this covers a stale session.
  if (!isBooker)
    return (
      <EnableBooker body="Turn on booker mode to set up your booker profile and start casting." />
    )

  return (
    <View className="bg-bg flex-1" style={{ paddingTop: insets.top }}>
      <View
        className="flex-row items-end justify-between gap-3"
        style={{ paddingTop: 18, paddingHorizontal: 20, paddingBottom: 12 }}
      >
        <ModeTitle title="Profile" withSwitcher={false} />
        <View className="flex-row items-center gap-2">
          <ModeSwitcher />
          <SettingsButton />
        </View>
      </View>

      <ScrollView className="flex-1" contentContainerClassName="pb-8">
        {!profile.data && profile.error ? (
          <ErrorState
            message={errorMessage(
              profile.error,
              "Could not load your booker profile"
            )}
            onRetry={() => void profile.refetch()}
          />
        ) : (
          <SkeletonHandoff
            loading={!profile.data}
            label="Loading your profile"
            skeleton={<ProfileSkeleton />}
          >
            {profile.data?.profile ? (
              <BookerDetails profile={profile.data.profile} />
            ) : (
              <View className="px-5 pt-2">
                <SetupPrompt />
              </View>
            )}
          </SkeletonHandoff>
        )}
      </ScrollView>
    </View>
  )
}

function ProfileSkeleton() {
  return (
    <>
      <View className="flex-row items-center gap-4 px-5 pt-2 pb-5">
        <Skeleton className="rounded-pill" style={{ width: 64, height: 64 }} />
        <View className="flex-1 gap-0.5">
          <SkeletonLine lineHeight={24} width="56%" />
          <SkeletonLine lineHeight={18} width="40%" />
        </View>
      </View>
      <ListSection title="Your booker profile">
        {(["16%", "26%", "22%", "28%"] as const).map((width) => (
          <View
            key={width}
            className="min-h-14 flex-row items-center gap-4 px-5 py-3"
          >
            <Skeleton className="h-6 w-6 rounded-pill" />
            <View className="flex-1">
              <SkeletonLine lineHeight={24} width={width} />
            </View>
            <SkeletonLine lineHeight={22} width={88} />
          </View>
        ))}
      </ListSection>
    </>
  )
}

function SetupPrompt() {
  return (
    <View className="bg-inverse gap-5 rounded-xl p-6">
      <View className="rounded-pill h-12 w-12 items-center justify-center bg-accent">
        <Icon name="briefcase" size={22} tone="onAccent" />
      </View>
      <View className="gap-2">
        <Text variant="title" tone="onInverse">
          Set up your booker profile
        </Text>
        <Text variant="body-sm" tone="onInverse" className="opacity-80">
          What you cast for, where you’re based and who you work with. It
          decides which talent you see first.
        </Text>
      </View>
      <Button
        label="Start setup"
        variant="onInk"
        icon="arrow-right"
        iconPosition="right"
        onPress={() => router.push("/booker-setup")}
      />
    </View>
  )
}

function BookerDetails({
  profile,
}: {
  profile: BookerProfile
}) {
  const { setAvatar, isPending } = useSetBookerAvatar()
  const verification =
    profile.verificationTier === "professional"
      ? "Verified"
      : profile.professionalVerificationPending
        ? "Under review"
        : "Not verified"
  const open = (href: Href) => () => router.push(href)

  /** Picks a photo and opens the crop screen, which uploads and saves it. */
  async function choosePhoto() {
    const images = await pickImageAssets(1)
    if (images.length === 0) return
    setPendingCrop({ images })
    router.push("/booker-photo")
  }

  async function removePhoto() {
    try {
      await setAvatar(null)
    } catch (caught) {
      Alert.alert("Could not remove your photo", errorMessage(caught, "Try again."))
    }
  }

  function changePhoto() {
    if (!profile.avatarUrl) {
      void choosePhoto()
      return
    }
    Alert.alert("Profile photo", undefined, [
      { text: "Choose photo", onPress: () => void choosePhoto() },
      { text: "Remove photo", style: "destructive", onPress: () => void removePhoto() },
      { text: "Cancel", style: "cancel" },
    ])
  }

  return (
    <>
      <View className="flex-row items-center gap-4 px-5 pt-2 pb-5">
        <ProfilePhotoButton
          imageUrl={profile.avatarUrl}
          disabled={isPending}
          onPress={changePhoto}
        />
        <View className="flex-1 gap-0.5">
          <Text variant="title-sm" numberOfLines={1}>
            {profile.companyName ?? "Independent"}
          </Text>
          <Text variant="footnote" tone="muted" numberOfLines={1}>
            {[bookerVerticalLabels[profile.vertical], profile.cityName]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </View>
      </View>

      <ListSection title="Your booker profile">
        <ListRow
          icon="clapperboard"
          title="Work"
          value={bookerVerticalLabels[profile.vertical]}
          onPress={open("/booker-profile/vertical")}
        />
        <ListRow
          icon="briefcase"
          title="Company"
          value={profile.companyName ?? "Independent"}
          onPress={open("/booker-profile/company")}
        />
        <ListRow
          icon="location"
          title="Based in"
          value={profile.cityName ?? "Not set"}
          onPress={open("/booker-profile/city")}
        />
        <ListRow
          icon="film"
          title="Casts for"
          subtitle={profile.typicalProjectTypes
            .map((t) => projectTypeLabels[t])
            .join(", ")}
          onPress={open("/booker-profile/projects")}
        />
      </ListSection>

      <ListSection title="Trust">
        <ListRow
          icon="verified"
          title="Professional verification"
          value={verification}
          onPress={open("/booker-verification")}
        />
      </ListSection>
    </>
  )
}
