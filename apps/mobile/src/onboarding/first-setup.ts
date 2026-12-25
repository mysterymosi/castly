import type { AccountMode } from "@/auth/session-provider"
import { queryClient, trpcQuery } from "@/trpc/query-client"

/**
 * Whether someone who just signed up on this side still has its setup to do. Asked rather than
 * assumed: "sign up" with an existing account's email signs in to it, profile and all. Also warms
 * the cache the setup screen opens from. If it can't be answered the app opens on the side's home
 * tab, which prompts for setup itself.
 */
export async function needsFirstSetup(mode: AccountMode): Promise<boolean> {
  try {
    if (mode === "booker") {
      const state = await queryClient.fetchQuery({
        ...trpcQuery.booker.getProfile.queryOptions(),
        retry: false,
      })
      return !state.profile
    }
    const state = await queryClient.fetchQuery({
      ...trpcQuery.talent.studio.get.queryOptions(),
      retry: false,
    })
    return !state.talent.profile.quickStartCompletedAt
  } catch {
    return false
  }
}
