import { Stack } from "expo-router"

import { useTokens } from "@/hooks/use-tokens"

/** The list sits under any project opened from another tab. */
export const unstable_settings = { initialRouteName: "index" }

export default function ProjectsLayout() {
  const { color } = useTokens()
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="[projectId]" />
      <Stack.Screen name="shortlist/[shortlistId]" />
      <Stack.Screen name="compare" />
      <Stack.Screen
        name="note"
        options={{
          presentation: "formSheet",
          sheetAllowedDetents: [0.5, 1],
          sheetGrabberVisible: true,
          sheetCornerRadius: 24,
          contentStyle: { backgroundColor: color.surface },
        }}
      />
      <Stack.Screen name="role" options={{ presentation: "modal" }} />
    </Stack>
  )
}
