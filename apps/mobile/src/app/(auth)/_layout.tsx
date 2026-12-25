import { Stack } from "expo-router"

import { useTokens } from "@/hooks/use-tokens"

export default function AuthLayout() {
  const { color } = useTokens()
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
      <Stack.Screen name="welcome" />
      {/* A full-screen sheet over Welcome, holding its own stack: swipe down to put it away. */}
      <Stack.Screen
        name="(sheet)"
        options={{ animation: "slide_from_bottom", gestureDirection: "vertical" }}
      />
    </Stack>
  )
}
