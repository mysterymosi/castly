import { colors, fontFamily } from "@workspace/ui-tokens"
import { usePathname } from "expo-router"
import { TabList, Tabs, TabSlot, TabTrigger, type TabTriggerSlotProps } from "expo-router/ui"
import { forwardRef, type ReactNode } from "react"
import { Pressable, Text, View } from "react-native"
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context"
import Svg, { Circle, Path } from "react-native-svg"

import { Icon } from "@/components/ui/icon"
import { SchemeOverride, useTokens } from "@/hooks/use-tokens"
import { useActiveMode } from "@/mode/active-mode"

/** Below the labels, as designed; more where the system's own inset (gesture bar) needs it. */
const BAR_BOTTOM = 18

/**
 * The web tab bar, drawn to the design (native builds use the system bar, `app-tabs.tsx`): a hairline, equal columns, the
 * viewfinder for the deck. One mode's tabs at a time: talent sees Inbox and Studio; bookers
 * Discover, Projects, Inbox and Profile. Studio and Profile hold the mode switch and Settings. It turns dark with the
 * deck, which is always projected on dark.
 */
export default function AppTabs() {
  const insets = useSafeAreaInsets()
  const talent = useActiveMode() === "talent"
  const onDeck = usePathname().startsWith("/discover")
  const bar = (
    <TabBar dark={onDeck} bottom={Math.max(BAR_BOTTOM, insets.bottom - 16)}>
      {talent ? null : (
        <>
          <TabTrigger name="discover" href="/discover" asChild>
            <TabButton icon="viewfinder" label="Discover" />
          </TabTrigger>
          <TabTrigger name="projects" href="/projects" asChild>
            <TabButton icon="projects" label="Projects" />
          </TabTrigger>
        </>
      )}
      <TabTrigger name="inbox" href="/inbox" asChild>
        <TabButton icon="inbox" label="Inbox" />
      </TabTrigger>
      {/* The person's own tab: the mode switch (its title) and Settings (its gear). */}
      {talent ? (
        <TabTrigger name="studio" href="/studio" asChild>
          <TabButton icon="account" label="Studio" />
        </TabTrigger>
      ) : (
        <TabTrigger name="profile" href="/profile" asChild>
          <TabButton icon="account" label="Profile" />
        </TabTrigger>
      )}
    </TabBar>
  )

  return (
    // Back never lands on a tab the current mode hides.
    <Tabs options={{ backBehavior: "none" }} style={{ flex: 1 }}>
      {/* Screens sit above the bar, so the home indicator's inset is the bar's, not theirs. */}
      <SafeAreaInsetsContext.Provider value={{ ...insets, bottom: 0 }}>
        <TabSlot style={{ flex: 1 }} />
      </SafeAreaInsetsContext.Provider>
      {/* The bar must be TabList's only child, with the triggers directly inside it: that is
          where Tabs looks for its routes. */}
      <TabList asChild>{bar}</TabList>
    </Tabs>
  )
}

/**
 * The bar itself. `TabList` hands its props on to this view. `dark` pins it, and the buttons
 * through `SchemeOverride`, to the dark palette while the deck is showing.
 */
const TabBar = forwardRef<View, { dark: boolean; bottom: number; children: ReactNode }>(function TabBar(
  { dark: pinned, bottom, children, ...props },
  ref
) {
  const tokens = useTokens()
  const dark = pinned || tokens.scheme === "dark"
  const color = pinned ? colors.dark : tokens.color
  return (
    <View
      ref={ref}
      {...props}
      accessibilityRole="tablist"
      style={{
        flexDirection: "row",
        borderTopWidth: 1,
        // Design: on dark the hairline is the muted surface, on light the border.
        borderTopColor: dark ? color.surfaceMuted : color.border,
        backgroundColor: dark ? color.bg : color.surface,
        paddingTop: 8,
        paddingHorizontal: 8,
        paddingBottom: bottom,
      }}
    >
      <SchemeOverride.Provider value={pinned ? "dark" : null}>{children}</SchemeOverride.Provider>
    </View>
  )
})

type TabIconName = "viewfinder" | "projects" | "inbox" | "account"

type TabButtonProps = TabTriggerSlotProps & { icon: TabIconName; label: string }

const TabButton = forwardRef<View, TabButtonProps>(function TabButton(
  { icon, label, isFocused, ...props },
  ref
) {
  const { color } = useTokens()
  const tint = isFocused ? color.text : color.textMuted
  return (
    <Pressable
      ref={ref}
      {...props}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!isFocused }}
      // A plain style, not a function: `TabTrigger asChild` merges its own style into it.
      className="active:opacity-60"
      style={{ flex: 1, minHeight: 52, alignItems: "center", justifyContent: "center", gap: 4 }}
    >
      <TabIcon name={icon} color={tint} accent={isFocused ? color.accent : tint} selected={!!isFocused} />
      <Text
        maxFontSizeMultiplier={1.3}
        style={{
          color: tint,
          fontFamily: isFocused ? fontFamily.bodySemibold : fontFamily.bodyMedium,
          fontSize: 11,
          lineHeight: 13,
        }}
      >
        {label}
      </Text>
    </Pressable>
  )
})

/**
 * The tab icons, 22pt: the brand viewfinder for the mode's home tab (its dot Safelight only when
 * selected), Phosphor for the rest, Fill when selected, as in the native bar (`assets/tabs`).
 */
function TabIcon({ name, color, accent, selected }: { name: TabIconName; color: string; accent: string; selected: boolean }) {
  if (name === "viewfinder")
    return (
      <Svg width={22} height={22} viewBox="0 0 48 48" fill="none">
        <Path d="M4 16V4h12M32 4h12v12M44 32v12H32M16 44H4V32" stroke={color} strokeWidth={4} />
        <Circle cx={24} cy={24} r={7} fill={accent} />
      </Svg>
    )
  const glyph = { projects: "clapperboard", inbox: "message", account: "person" } as const
  return <Icon name={glyph[name]} size={22} color={color} weight={selected ? "fill" : "regular"} />
}
