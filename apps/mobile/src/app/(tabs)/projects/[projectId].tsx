import { useMutation, useQuery } from "@tanstack/react-query"
import { TRPCClientError } from "@trpc/client"
import {
  bookerProfileStateSchema,
  projectDetailSchema,
  projectTypeLabels,
  type ProjectDetail,
  type Role,
} from "@workspace/schema"
import { fontFamily } from "@workspace/ui-tokens"
import { router, useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { Alert, Text as RNText, View } from "react-native"
import Animated, {
  type SharedValue,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { scheduleOnRN } from "react-native-worklets"

import { errorMessage } from "@/auth/session-provider"
import { cacheProjectDetail } from "@/booker/project-cache"
import { VerificationSheet } from "@/booker/verification-sheet"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { Screen } from "@/components/ui/screen"
import { ScreenHeader } from "@/components/ui/screen-header"
import { Skeleton, SkeletonGroup, SkeletonHandoff, SkeletonLine } from "@/components/ui/skeleton"
import { EmptyState, ErrorState } from "@/components/ui/states"
import { Switch } from "@/components/ui/switch"
import { useTokens } from "@/hooks/use-tokens"
import { haptics } from "@/lib/haptics"
import { FaceStack, Kicker, Pill, longDate, plural, roleFacts, roleStatus, useShortlistFaces } from "@/projects/ui"
import { trpcQuery } from "@/trpc/query-client"

function openRole(role: Role) {
  router.push({ pathname: "/projects/role", params: { projectId: role.projectId, roleId: role.id } })
}

function openShortlist(role: Role) {
  if (!role.shortlistId) return
  router.push({ pathname: "/projects/shortlist/[shortlistId]", params: { shortlistId: role.shortlistId } })
}

/** The project's header: back and options, then the type and first shoot, the name, and the counts. */
function Header({ project, onOptions }: { project: ProjectDetail; onOptions: (() => void) | null }) {
  const { color } = useTokens()
  const kicker = [
    project.type ? projectTypeLabels[project.type] : null,
    project.shootStartsOn ? `Shoots ${longDate(project.shootStartsOn)}` : null,
    project.status === "archived" ? "Archived" : null,
  ]
    .filter(Boolean)
    .join(" · ")
  return (
    <View style={{ paddingHorizontal: 20, paddingBottom: 8, gap: 14 }}>
      <View className="flex-row justify-between" style={{ marginHorizontal: -4 }}>
        <IconButton icon="chevron-left" variant="glass" accessibilityLabel="Back to projects" onPress={() => router.back()} />
        {onOptions ? <IconButton icon="more" variant="glass" accessibilityLabel="Project options" onPress={onOptions} /> : null}
      </View>
      <View style={{ gap: 8 }}>
        {kicker ? <Kicker tracking={1.2}>{kicker}</Kicker> : null}
        {/* Design: 600 36px / 1.05, tracked -0.9. */}
        <RNText
          accessibilityRole="header"
          numberOfLines={2}
          maxFontSizeMultiplier={1.2}
          style={{ fontFamily: fontFamily.bodySemibold, fontSize: 36, lineHeight: 38, letterSpacing: -0.9, color: color.text }}
        >
          {project.name}
        </RNText>
        <View className="flex-row flex-wrap" style={{ gap: 6 }}>
          <Pill tone="glass" label={plural(project.roleCount, "role")} />
          {project.shortlistedCount > 0 ? <Pill tone="glass" label={`${project.shortlistedCount} shortlisted`} /> : null}
          {project.matchCount > 0 ? <Pill tone="glass" label={plural(project.matchCount, "chat")} /> : null}
        </View>
      </View>
    </View>
  )
}

function boardCaption(role: Role) {
  if (role.boardRemoval === "fee_solicitation") return "Removed by Castly for asking talent to pay."
  if (role.boardRemoval === "prohibited_question") {
    return "Removed by Castly for asking about something we don't allow, such as religion or marital status."
  }
  if (role.boardRemoval) return "Removed by Castly for breaking our rules."
  if (role.isPublished && role.shootOver) {
    return "Hidden from talent because the shoot dates have passed. Edit them to show it again."
  }
  return role.isPublished ? "Talent can see this role." : "Off. Only you can see this role."
}

/**
 * One role: name and facts, its status, and who's on its shortlist, then its three actions: edit
 * the role (an icon), open its shortlist, and find talent for it in Discover, and last whether it is
 * on the open-roles board. An archived project's roles only open their shortlists.
 */
function RoleCard({
  role,
  projectName,
  editable,
  publishing,
  onPublishedChange,
}: {
  role: Role
  projectName: string
  editable: boolean
  publishing: boolean
  onPublishedChange: (published: boolean) => void
}) {
  const { color } = useTokens()
  const faces = useShortlistFaces(role.shortlistedCount > 0 ? role.shortlistId : null)
  const status = roleStatus(role)
  const facts = roleFacts(role).join(" · ")
  const hasShortlist = role.shortlistedCount > 0 && !!role.shortlistId
  return (
    <View className="bg-surface border-border rounded-xl border" style={{ gap: 14, paddingVertical: 14, paddingHorizontal: 16 }}>
      <View className="flex-row items-start justify-between" style={{ gap: 10 }}>
        <View className="flex-1" style={{ gap: 4 }}>
          <RNText
            numberOfLines={2}
            maxFontSizeMultiplier={1.3}
            style={{ fontFamily: fontFamily.bodySemibold, fontSize: 18, lineHeight: 22, letterSpacing: -0.2, color: color.text }}
          >
            {role.name}
          </RNText>
          {facts ? <Kicker>{facts}</Kicker> : null}
        </View>
        <Pill tone={status === "brief" ? "alert" : "ink"} label={status === "brief" ? "Brief needed" : "Casting"} />
      </View>
      {hasShortlist ? (
        <View className="flex-row items-center" style={{ gap: 10 }}>
          <FaceStack faces={faces} total={role.shortlistedCount} ring={color.surface} />
          {role.matchCount > 0 ? (
            <RNText style={{ fontFamily: fontFamily.body, fontSize: 13, lineHeight: 17, color: color.textMuted }}>
              {role.matchCount} mutual
            </RNText>
          ) : null}
        </View>
      ) : (
        <RNText style={{ fontFamily: fontFamily.body, fontSize: 13, lineHeight: 17, color: color.textMuted }}>
          No one shortlisted yet
        </RNText>
      )}
      <View className="flex-row" style={{ gap: 8 }}>
        {editable ? (
          <IconButton
            icon="note"
            size={36}
            variant="outline"
            accessibilityLabel={`Edit ${role.name}`}
            onPress={() => openRole(role)}
            testID={`role-edit-${role.id}`}
          />
        ) : null}
        {/* Plain wrappers carry the flex: the Button's own (animated) view drops a flex class. */}
        <View style={{ flex: 1.25 }}>
          <Button
            size="sm"
            variant="secondary"
            icon="bookmark"
            label="View shortlist"
            accessibilityLabel={`Shortlist for ${role.name}`}
            disabled={!hasShortlist}
            onPress={() => openShortlist(role)}
            className="px-2"
            testID={`role-shortlist-${role.id}`}
          />
        </View>
        {editable ? (
          <View style={{ flex: 1 }}>
            <Button
              size="sm"
              icon="search"
              label="Find talent"
              accessibilityLabel={`Find talent for ${role.name}`}
              onPress={() =>
                router.navigate({
                  pathname: "/discover",
                  params: { roleId: role.id, roleName: role.name, projectName },
                })
              }
              className="px-2"
              testID={`role-find-${role.id}`}
            />
          </View>
        ) : null}
      </View>
      {editable ? (
        <View className="border-border flex-row items-center border-t" style={{ gap: 12, paddingTop: 14 }}>
          <View className="flex-1" style={{ gap: 2 }}>
            <RNText style={{ fontFamily: fontFamily.bodySemibold, fontSize: 14, lineHeight: 18, color: color.text }}>
              Open-roles board
            </RNText>
            <RNText style={{ fontFamily: fontFamily.body, fontSize: 13, lineHeight: 17, color: color.textMuted }}>
              {boardCaption(role)}
            </RNText>
          </View>
          <Switch
            value={role.isPublished}
            onValueChange={onPublishedChange}
            disabled={publishing || !!role.boardRemoval}
            accessibilityLabel={`Show ${role.name} on the open-roles board`}
            accessibilityHint={boardCaption(role)}
            testID={`role-publish-${role.id}`}
          />
        </View>
      ) : null}
    </View>
  )
}

const BAR_HEIGHT = 52

/**
 * The bar that drops from the top once the header and the "Roles / Add role" row have scrolled
 * away, and lifts back out as they return. All positioning sits in the animated style; the look
 * is on the plain views inside (NativeWind drops plain styles beside an animated one).
 */
function StickyBar({
  name,
  shown,
  progress,
  onAddRole,
}: {
  name: string
  shown: boolean
  progress: SharedValue<number>
  onAddRole: (() => void) | null
}) {
  const insets = useSafeAreaInsets()
  const style = useAnimatedStyle(() => ({
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    opacity: progress.get(),
    transform: [{ translateY: (progress.get() - 1) * (insets.top + BAR_HEIGHT) }],
  }))
  return (
    <Animated.View
      style={style}
      pointerEvents={shown ? "box-none" : "none"}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
    >
      <View className="bg-bg border-border border-b" style={{ paddingTop: insets.top }}>
        <View className="flex-row items-center justify-between" style={{ height: BAR_HEIGHT, paddingHorizontal: 20, gap: 12 }}>
          <RNText
            accessibilityRole="header"
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}
            className="text-text flex-1"
            style={{ fontFamily: fontFamily.bodySemibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.2 }}
          >
            {name}
          </RNText>
          {onAddRole ? (
            <View>
              <Button
                size="sm"
                variant="secondary"
                icon="plus"
                label="Add role"
                onPress={onAddRole}
                className="px-4"
                testID="sticky-add-role"
              />
            </View>
          ) : null}
        </View>
      </View>
    </Animated.View>
  )
}

/** The project before it loads: a working back button, then the header's and role cards' shapes. */
function ProjectSkeleton() {
  const insets = useSafeAreaInsets()
  return (
    <View className="bg-bg flex-1" style={{ paddingTop: insets.top + 6, paddingHorizontal: 20, gap: 14 }}>
      <View className="flex-row" style={{ marginHorizontal: -4 }}>
        <IconButton icon="chevron-left" variant="glass" accessibilityLabel="Back to projects" onPress={() => router.back()} />
      </View>
      <SkeletonGroup label="Loading project">
        <View style={{ gap: 8 }}>
          <SkeletonLine lineHeight={13} width="46%" />
          <SkeletonLine lineHeight={38} width="78%" />
          <View className="flex-row" style={{ gap: 6 }}>
            <Skeleton className="rounded-pill" style={{ width: 64, height: 26 }} />
            <Skeleton className="rounded-pill" style={{ width: 96, height: 26 }} />
          </View>
        </View>
        <View style={{ paddingTop: 26, gap: 10 }}>
          <View className="justify-center" style={{ minHeight: 36 }}>
            <SkeletonLine lineHeight={24} width="20%" />
          </View>
          {(["62%", "48%"] as const).map((width) => (
            <View
              key={width}
              className="bg-surface border-border rounded-xl border"
              style={{ gap: 14, paddingVertical: 14, paddingHorizontal: 16 }}
            >
              <View style={{ gap: 4 }}>
                <SkeletonLine lineHeight={22} width={width} />
                <SkeletonLine lineHeight={13} width="40%" />
              </View>
              <SkeletonLine lineHeight={17} width="44%" />
              <View className="flex-row" style={{ gap: 8 }}>
                <Skeleton className="h-9 w-9 rounded-pill" />
                <Skeleton className="h-9 rounded-pill" style={{ flex: 1.25 }} />
                <Skeleton className="h-9 rounded-pill" style={{ flex: 1 }} />
              </View>
            </View>
          ))}
        </View>
      </SkeletonGroup>
    </View>
  )
}

export default function ProjectScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>()
  const insets = useSafeAreaInsets()
  const { color } = useTokens()
  const projectQuery = useQuery(
    trpcQuery.project.get.queryOptions({ projectId }, { select: projectDetailSchema.parse }),
  )
  const archiveProject = useMutation(
    trpcQuery.project.archive.mutationOptions({ onSuccess: cacheProjectDetail }),
  )

  const profileQuery = useQuery(
    trpcQuery.booker.getProfile.queryOptions(undefined, { select: bookerProfileStateSchema.parse }),
  )
  const publishRole = useMutation(trpcQuery.role.publish.mutationOptions({ onSuccess: cacheProjectDetail }))
  const unpublishRole = useMutation(trpcQuery.role.unpublish.mutationOptions({ onSuccess: cacheProjectDetail }))
  const [verificationOpen, setVerificationOpen] = useState(false)

  // The sticky bar: shown once the scroll passes the foot of the "Roles / Add role" row.
  const reduceMotion = useReducedMotion()
  const scrollY = useSharedValue(0)
  // Where the "Roles" row ends: its block's offset in the list plus the row's foot inside the block.
  const rolesBlockY = useSharedValue(Number.POSITIVE_INFINITY)
  const rolesRowFoot = useSharedValue(0)
  const barProgress = useSharedValue(0)
  const [barShown, setBarShown] = useState(false)
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.set(event.contentOffset.y)
  })
  useAnimatedReaction(
    () => scrollY.get() > rolesBlockY.get() + rolesRowFoot.get() - insets.top,
    (past, previous) => {
      if (past === previous) return
      barProgress.set(withTiming(past ? 1 : 0, { duration: reduceMotion ? 0 : 220 }))
      scheduleOnRN(setBarShown, past)
    },
  )

  const project = projectQuery.data
  if (!project && projectQuery.error) {
    return (
      <Screen edges={["top"]} header={<ScreenHeader onBack={() => router.back()} />} contentClassName="justify-center">
        <ErrorState
          message={errorMessage(projectQuery.error, "Could not load this project")}
          onRetry={() => void projectQuery.refetch()}
        />
      </Screen>
    )
  }
  if (!project) return <SkeletonHandoff loading fill skeleton={<ProjectSkeleton />} />

  const active = project.status === "active"

  async function archive() {
    try {
      await archiveProject.mutateAsync({ projectId })
      haptics.success()
      router.back()
    } catch (caught) {
      haptics.error()
      Alert.alert("Couldn't archive the project", errorMessage(caught, "Try again in a moment."))
    }
  }

  async function setPublished(role: Role, published: boolean) {
    try {
      await (published ? publishRole : unpublishRole).mutateAsync({ roleId: role.id })
      haptics.success()
    } catch (caught) {
      haptics.error()
      // The profile here hadn't loaded, or approval has changed since it did.
      if (caught instanceof TRPCClientError && caught.data?.verificationRequired === true) {
        // Refreshed first, or the sheet could open saying an old approval still stands.
        await profileQuery.refetch()
        setVerificationOpen(true)
        return
      }
      Alert.alert(
        published ? "Couldn't publish the role" : "Couldn't take the role down",
        errorMessage(caught, "Try again in a moment."),
        published
          ? [{ text: "Edit role", onPress: () => openRole(role) }, { text: "OK", style: "cancel" }]
          : undefined,
      )
    }
  }

  function onPublishedChange(role: Role, published: boolean) {
    if (!published) return void setPublished(role, false)
    // The API enforces this too; asking first saves a failed request.
    const profile = profileQuery.data?.profile
    if (profile && profile.verificationTier !== "professional") return setVerificationOpen(true)
    Alert.alert(
      "Show this role to talent?",
      "Talent will see its name, brief, category, location, dates, rate and whether you're verified. Your name, company and project stay hidden, so check the brief doesn't mention them if this casting is confidential.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Publish", onPress: () => void setPublished(role, true) },
      ],
    )
  }

  function addRole() {
    router.push({ pathname: "/projects/role", params: { projectId: project!.id } })
  }

  function options() {
    Alert.alert(project!.name, undefined, [
      {
        text: "Archive project",
        style: "destructive",
        onPress: () =>
          Alert.alert("Archive this project?", "It leaves your project list and becomes read-only.", [
            { text: "Cancel", style: "cancel" },
            { text: "Archive", style: "destructive", onPress: () => void archive() },
          ]),
      },
      { text: "Cancel", style: "cancel" },
    ])
  }

  return (
    <SkeletonHandoff loading={false} fill>
      <View className="bg-bg flex-1">
        <Animated.ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          contentContainerStyle={{ paddingTop: insets.top + 6, paddingBottom: insets.bottom + 32 }}
          showsVerticalScrollIndicator={false}
          // The header pads for the status bar and the list's foot for the tab bar, so the automatic
          // insets are off.
          contentInsetAdjustmentBehavior="never"
        >
          <Header project={project} onOptions={active ? options : null} />
          <View
            style={{ paddingTop: 18, paddingHorizontal: 20, gap: 10 }}
            onLayout={(e) => rolesBlockY.set(e.nativeEvent.layout.y)}
          >
            <View
              className="flex-row items-center justify-between"
              onLayout={(e) => rolesRowFoot.set(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}
            >
              <RNText
                accessibilityRole="header"
                style={{ fontFamily: fontFamily.bodySemibold, fontSize: 20, lineHeight: 24, letterSpacing: -0.3, color: color.text }}
              >
                Roles
              </RNText>
              {active ? (
                <View>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="plus"
                    label="Add role"
                    onPress={addRole}
                    className="px-4"
                    testID="add-role"
                  />
                </View>
              ) : null}
            </View>
            {project.roles.length === 0 ? (
              <EmptyState
                icon="person"
                title="No roles yet"
                body="Add a role with a written brief — e.g. “Lead actress, 25–30, Yoruba-speaking”."
              />
            ) : (
              project.roles.map((role) => (
                <RoleCard
                  key={role.id}
                  role={role}
                  projectName={project.name}
                  editable={active}
                  publishing={publishRole.isPending || unpublishRole.isPending}
                  onPublishedChange={(published) => onPublishedChange(role, published)}
                />
              ))
            )}
          </View>
        </Animated.ScrollView>
        <StickyBar
          name={project.name}
          shown={barShown}
          progress={barProgress}
          onAddRole={active ? addRole : null}
        />
        <VerificationSheet
          open={verificationOpen}
          onClose={() => setVerificationOpen(false)}
          profile={profileQuery.data?.profile ?? null}
          action="publish roles"
        />
      </View>
    </SkeletonHandoff>
  )
}
