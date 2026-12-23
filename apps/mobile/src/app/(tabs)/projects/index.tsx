import { useQuery } from "@tanstack/react-query"
import {
  bookerProfileStateSchema,
  projectListSchema,
  projectTypeLabels,
  type ProjectSummary,
} from "@workspace/schema"
import { fontFamily } from "@workspace/ui-tokens"
import { router } from "expo-router"
import { useState } from "react"
import { Text as RNText, View } from "react-native"
import Animated, {
  LayoutAnimationConfig,
  SlideInLeft,
  SlideInRight,
  SlideOutLeft,
  SlideOutRight,
  useReducedMotion,
} from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { errorMessage, useSession } from "@/auth/session-provider"
import { EnableBooker, FinishBookerProfile } from "@/booker/booker-gate"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { PressableScale } from "@/components/ui/pressable-scale"
import { Screen } from "@/components/ui/screen"
import { SkeletonHandoff, SkeletonLine } from "@/components/ui/skeleton"
import { EmptyState, ErrorState } from "@/components/ui/states"
import { useTokens } from "@/hooks/use-tokens"
import { ShortlistsList } from "@/projects/shortlists-list"
import { Kicker, plural, shortDate, TabBadge } from "@/projects/ui"
import { trpcQuery } from "@/trpc/query-client"

const SLIDE_MS = 260

/** "6 shortlisted · Shoots 14 Mar"; a project without roles says so. */
function projectMeta(project: ProjectSummary) {
  if (project.roleCount === 0) return "No roles yet"
  return [
    project.shortlistedCount > 0
      ? `${project.shortlistedCount} shortlisted`
      : plural(project.roleCount, "role"),
    project.shootStartsOn ? `Shoots ${shortDate(project.shootStartsOn)}` : null,
  ]
    .filter(Boolean)
    .join(" · ")
}

function ProjectRow({ project }: { project: ProjectSummary }) {
  const { color } = useTokens()
  const meta = projectMeta(project)
  const type = project.type ? projectTypeLabels[project.type] : null
  return (
    <PressableScale
      haptic="selection"
      accessibilityRole="button"
      accessibilityLabel={[type, project.name, meta].filter(Boolean).join(", ")}
      onPress={() =>
        router.push({
          pathname: "/projects/[projectId]",
          params: { projectId: project.id },
        })
      }
      className="flex-row items-center border-b border-border"
      style={{ gap: 14, paddingVertical: 16 }}
    >
      <View className="flex-1" style={{ gap: 4, minWidth: 0 }}>
        {type ? <Kicker>{type}</Kicker> : null}
        <RNText
          numberOfLines={2}
          maxFontSizeMultiplier={1.3}
          style={{
            fontFamily: fontFamily.bodySemibold,
            fontSize: 19,
            lineHeight: 22,
            letterSpacing: -0.3,
            color: project.roleCount === 0 ? color.textMuted : color.text,
          }}
        >
          {project.name}
        </RNText>
        <RNText
          numberOfLines={1}
          maxFontSizeMultiplier={1.4}
          style={{
            fontFamily: fontFamily.body,
            fontSize: 14,
            lineHeight: 18,
            color: color.textMuted,
          }}
        >
          {meta}
        </RNText>
      </View>
      <Icon name="chevron-right" size={18} tone="textMuted" />
    </PressableScale>
  )
}

function ProjectsSkeleton() {
  return (
    <View className="border-t border-border">
      {(["58%", "72%", "46%", "64%"] as const).map((width) => (
        <View key={width} className="border-b border-border" style={{ gap: 4, paddingVertical: 16 }}>
          <SkeletonLine lineHeight={13} width="24%" />
          <SkeletonLine lineHeight={22} width={width} />
          <SkeletonLine lineHeight={18} width="40%" />
        </View>
      ))}
    </View>
  )
}

export default function ProjectsScreen() {
  const [tab, setTab] = useState<"projects" | "shortlists">("projects")
  const insets = useSafeAreaInsets()
  const reduceMotion = useReducedMotion()
  const { me } = useSession()
  const isBooker = !!me?.modes.includes("booker")
  const profileQuery = useQuery(
    trpcQuery.booker.getProfile.queryOptions(undefined, {
      enabled: isBooker,
      select: bookerProfileStateSchema.parse,
    })
  )
  const listQuery = useQuery(
    trpcQuery.project.list.queryOptions(
      { includeArchived: false },
      { enabled: isBooker, select: projectListSchema.parse }
    )
  )

  if (!isBooker) {
    return (
      <EnableBooker body="Projects hold the roles you're casting, each with a written brief." />
    )
  }

  const loaded =
    profileQuery.data && listQuery.data
      ? {
          hasProfile: profileQuery.data.profile !== null,
          projects: listQuery.data.projects,
        }
      : null
  const loadError = profileQuery.error ?? listQuery.error
  if (!loaded && loadError) {
    return (
      <Screen edges={["top"]} contentClassName="justify-center">
        <ErrorState
          message={errorMessage(loadError, "Could not load your projects")}
          onRetry={() => {
            void profileQuery.refetch()
            void listQuery.refetch()
          }}
        />
      </Screen>
    )
  }
  if (loaded && !loaded.hasProfile) {
    return (
      <FinishBookerProfile body="Tell us what kind of work you do before you start a project." />
    )
  }

  // Each pane slides in from the side its tab sits on and leaves toward it: Projects is the left
  // pane, Shortlists the right.
  const projectsMotion = reduceMotion
    ? {}
    : {
        entering: SlideInLeft.duration(SLIDE_MS),
        exiting: SlideOutLeft.duration(SLIDE_MS),
      }
  const shortlistsMotion = reduceMotion
    ? {}
    : {
        entering: SlideInRight.duration(SLIDE_MS),
        exiting: SlideOutRight.duration(SLIDE_MS),
      }

  return (
    <View className="flex-1">
      <Screen scroll edges={["top"]}>
        <View
          style={{
            paddingTop: 18,
            paddingBottom: 14,
            minHeight: 76,
            justifyContent: "center",
          }}
        >
          {/* Design: 600 33px, tracked -0.82. */}
          <RNText
            accessibilityRole="header"
            maxFontSizeMultiplier={1.2}
            className="text-text"
            style={{
              fontFamily: fontFamily.bodySemibold,
              fontSize: 33,
              lineHeight: 36,
              letterSpacing: -0.82,
            }}
          >
            Projects
          </RNText>
        </View>
        <View
          className="flex-row"
          style={{ gap: 8, paddingBottom: 14 }}
          accessibilityRole="tablist"
        >
          <TabBadge
            label="Projects"
            selected={tab === "projects"}
            onPress={() => setTab("projects")}
            testID="tab-projects"
          />
          <TabBadge
            label="Shortlists"
            selected={tab === "shortlists"}
            onPress={() => setTab("shortlists")}
            testID="tab-shortlists"
          />
        </View>
        {/* The first pane is just there, for its skeleton to fade in place; later ones slide. */}
        <LayoutAnimationConfig skipEntering>
          {tab === "shortlists" ? (
            <Animated.View key="shortlists" {...shortlistsMotion}>
              <ShortlistsList />
            </Animated.View>
          ) : (
            <Animated.View key="projects" {...projectsMotion}>
              <SkeletonHandoff loading={!loaded} label="Loading projects" skeleton={<ProjectsSkeleton />}>
                {loaded?.projects.length === 0 ? (
                  <EmptyState
                    icon="clapperboard"
                    title="No projects yet"
                    body="A project holds the roles you're casting — e.g. “Bank commercial — March”."
                  />
                ) : (
                  <View className="border-t border-border">
                    {loaded?.projects.map((project) => (
                      <ProjectRow key={project.id} project={project} />
                    ))}
                  </View>
                )}
              </SkeletonHandoff>
              {/* Room for the floating button over the last row. */}
              <View style={{ height: 72 }} />
            </Animated.View>
          )}
        </LayoutAnimationConfig>
      </Screen>
      {loaded && tab === "projects" ? (
        // Floats over the list, above the tab bar (whose height the bottom inset carries).
        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: insets.bottom + 14,
            alignItems: "flex-end",
            paddingHorizontal: 20,
          }}
        >
          <View>
            <Button
              size="md"
              variant="secondary"
              icon="plus"
              label="Create"
              accessibilityLabel="New project"
              onPress={() => router.push("/projects/new")}
              className="px-6"
              testID="project-create"
            />
          </View>
        </View>
      ) : null}
    </View>
  )
}
