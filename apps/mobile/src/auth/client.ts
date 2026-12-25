import { invoke, publicTrpc, trpc } from "@/trpc/client"

export const authApi = {
  requestOtp(input: Parameters<typeof trpc.auth.requestOtp.mutate>[0]) {
    return invoke(() => publicTrpc.auth.requestOtp.mutate(input))
  },
  verifyOtp(input: Parameters<typeof trpc.auth.verifyOtp.mutate>[0]) {
    return invoke(() => publicTrpc.auth.verifyOtp.mutate(input))
  },
  refresh(refreshToken: string) {
    return invoke(() => publicTrpc.auth.refresh.mutate({ refreshToken }))
  },
  signOut(signal: AbortSignal) {
    return invoke(() => trpc.auth.signOut.mutate(undefined, { signal }))
  },
  me() {
    return invoke(() => trpc.auth.me.query())
  },
  enableMode(mode: Parameters<typeof trpc.auth.enableMode.mutate>[0]["mode"]) {
    return invoke(() => trpc.auth.enableMode.mutate({ mode }))
  },
  setActiveMode(mode: Parameters<typeof trpc.auth.setActiveMode.mutate>[0]["mode"]) {
    return invoke(() => trpc.auth.setActiveMode.mutate({ mode }))
  },
}
