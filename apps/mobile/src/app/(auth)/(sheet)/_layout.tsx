import { Stack } from "expo-router"

import { useTokens } from "@/hooks/use-tokens"

/** Email, birthday (sign-up only) and code: steps pushed inside the one sheet. */
export default function AuthSheetLayout() {
  const { color } = useTokens()
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />
}
