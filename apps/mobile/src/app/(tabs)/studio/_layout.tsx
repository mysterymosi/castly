import { Stack } from "expo-router"

import { useSession } from "@/auth/session-provider"
import { useTokens } from "@/hooks/use-tokens"
import { UploadQueueProvider } from "@/media/upload-queue-provider"
import { StudioProvider, useStudio } from "@/studio/studio-provider"

/** The hub sits under any studio screen opened directly, as quick start is after sign-up. */
export const unstable_settings = { initialRouteName: "index" }

function StudioStack() {
  const { color } = useTokens()
  const { reload } = useStudio()
  return (
    <UploadQueueProvider onStudioChanged={reload}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="quick-start" options={{ presentation: "fullScreenModal", animation: "slide_from_bottom" }} />
        <Stack.Screen name="highlights" />
        <Stack.Screen name="photos" />
        <Stack.Screen name="showreel" />
        <Stack.Screen name="canvas" />
        <Stack.Screen name="categories" />
        <Stack.Screen name="edit/[type]" />
        <Stack.Screen name="credit" options={{ presentation: "modal" }} />
        <Stack.Screen
          name="crop"
          options={{ presentation: "fullScreenModal", animation: "slide_from_bottom", gestureEnabled: false }}
        />
        <Stack.Screen name="preview" options={{ presentation: "modal" }} />
      </Stack>
    </UploadQueueProvider>
  )
}

export default function StudioLayout() {
  const { me } = useSession()
  const isTalent = !!me?.modes.includes("talent")

  return (
    <StudioProvider enabled={isTalent}>
      <StudioStack />
    </StudioProvider>
  )
}
