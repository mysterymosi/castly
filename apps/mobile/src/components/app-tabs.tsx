import { fontFamily } from "@workspace/ui-tokens"
import { NativeTabs } from "expo-router/unstable-native-tabs"
import { Platform } from "react-native"

import { useTokens } from "@/hooks/use-tokens"
import { haptics } from "@/lib/haptics"
import { useActiveMode } from "@/mode/active-mode"

/**
 * The system tab bar (Liquid Glass on iOS 26, Material on Android), tinted to the brand. One mode's
 * tabs at a time: talent sees Roles, Inbox and Studio; bookers Discover, Projects, Inbox and Profile.
 * Studio and Profile hold the mode switch and Settings. Hidden tabs can't be navigated to, so a
 * mode's screens stay out of the other mode entirely. The web build draws its own bar: see
 * `app-tabs.web.tsx`.
 */
export default function AppTabs() {
  const { color } = useTokens()
  const talent = useActiveMode() === "talent"

  return (
    <NativeTabs
      // Back never lands on a tab the current mode hides: the default returns to the initial route
      // (`inbox`), and a mode's own tabs are the only ones it should reach.
      backBehavior="none"
      labelStyle={labelStyle(color)}
      {...Platform.select({
        // Liquid Glass picks its own label and icon colours from what is behind it (the deck is
        // dark, the rest light); a fixed colour would vanish on one of them. Only the selection
        // is branded: Safelight, the viewfinder's dot.
        ios: { tintColor: color.accent },
        default: {
          backgroundColor: color.surface,
          indicatorColor: color.surfaceMuted,
          tintColor: color.text,
          iconColor: { default: color.textMuted, selected: color.text },
          rippleColor: color.surfaceMuted,
        },
      })}
    >
      {/* Phosphor glyphs rendered to template images (`assets/tabs`, from the canvas's set), so
          the system tints them; Fill when selected. The viewfinder, the brand mark, stands for
          the deck. */}
      <NativeTabs.Trigger name="discover" listeners={tabListeners} hidden={talent}>
        <NativeTabs.Trigger.Label>Discover</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={tabIcons.viewfinder} renderingMode="template" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="projects" listeners={tabListeners} hidden={talent}>
        <NativeTabs.Trigger.Label>Projects</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={tabIcons.projects} renderingMode="template" />
      </NativeTabs.Trigger>

      {/* Shares the Projects icon: the two never show together. */}
      <NativeTabs.Trigger name="open-roles" listeners={tabListeners} hidden={!talent}>
        <NativeTabs.Trigger.Label>Roles</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={tabIcons.projects} renderingMode="template" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="inbox" listeners={tabListeners}>
        <NativeTabs.Trigger.Label>Inbox</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={tabIcons.inbox} renderingMode="template" />
      </NativeTabs.Trigger>

      {/* The last slot is the person's own: the talent's studio, the booker's profile. Each carries
          the mode switch (its title) and Settings (its gear). */}
      <NativeTabs.Trigger name="studio" listeners={tabListeners} hidden={!talent}>
        <NativeTabs.Trigger.Label>Studio</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={tabIcons.account} renderingMode="template" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="profile" listeners={tabListeners} hidden={talent}>
        <NativeTabs.Trigger.Label>Profile</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={tabIcons.account} renderingMode="template" />
      </NativeTabs.Trigger>
    </NativeTabs>
  )
}

/** `tabPress` is only emitted for taps on the bar, never for `router.navigate` from a screen. */
const tabListeners = { tabPress: () => haptics.selection() }

const tabIcons = {
  viewfinder: {
    default: require("../../assets/tabs/viewfinder.png"),
    selected: require("../../assets/tabs/viewfinder-selected.png"),
  },
  projects: {
    default: require("../../assets/tabs/projects.png"),
    selected: require("../../assets/tabs/projects-selected.png"),
  },
  inbox: {
    default: require("../../assets/tabs/inbox.png"),
    selected: require("../../assets/tabs/inbox-selected.png"),
  },
  account: {
    default: require("../../assets/tabs/account.png"),
    selected: require("../../assets/tabs/account-selected.png"),
  },
}

type Palette = ReturnType<typeof useTokens>["color"]

/** Inter Tight on every platform; colours only where the system doesn't choose them (Android). */
function labelStyle(color: Palette) {
  const ios = Platform.OS === "ios"
  return {
    default: { fontFamily: fontFamily.bodyMedium, fontSize: 11, ...(ios ? null : { color: color.textMuted }) },
    selected: { fontFamily: fontFamily.bodySemibold, fontSize: 11, ...(ios ? null : { color: color.text }) },
  }
}
