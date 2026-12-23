import type { Me, Session } from "@workspace/schema"
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react"

import { authApi } from "@/auth/client"
import { clearSession, currentUser, saveSession } from "@/auth/session"
import { clearActiveMode, setActiveMode } from "@/mode/mode-store"
import { pushDeviceOptions } from "@/notification/device-query"
import { revokePushDevice, watchPushDevice } from "@/notification/push"
import { queryClient } from "@/trpc/query-client"

type SessionStatus = "loading" | "signedOut" | "signedIn"

/** A side of Castly a person can sign up for (`me.modes`, less admin, which is granted). */
export type AccountMode = Exclude<Me["modes"][number], "admin">

/**
 * Email captured before the code step. New accounts also include a date of birth, and the side
 * chosen on Welcome ("I'm talent" / "I'm booking"), turned on as the session starts.
 */
export type SignInDraft = { email: string; dateOfBirth?: string; intent?: AccountMode }

type SessionValue = {
  status: SessionStatus
  me: Me | null
  draft: SignInDraft
  setDraft: (draft: SignInDraft) => void
  /** `intent`: the mode to turn on before the app opens, so it opens on that side. */
  signIn: (session: Session, intent?: AccountMode) => Promise<void>
  signOut: () => Promise<void>
  refreshMe: () => Promise<void>
}

const SessionContext = createContext<SessionValue | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>("loading")
  const [me, setMe] = useState<Me | null>(null)
  const [draft, setDraft] = useState<SignInDraft>({ email: "" })

  useEffect(() => {
    let cancelled = false
    currentUser()
      .then((user) => {
        if (cancelled) return
        setMe(user)
        setStatus(user ? "signedIn" : "signedOut")
      })
      .catch(() => {
        if (!cancelled) setStatus("signedOut")
      })
    return () => {
      cancelled = true
    }
  }, [])

  const signIn = useCallback(async (session: Session, intent?: AccountMode) => {
    await saveSession(session)
    // Best effort: if it fails, that side's own screen still offers to turn the mode on.
    if (intent) await authApi.enableMode(intent).catch(() => {})
    const signedIn = await authApi.me()
    // Open on the side the account last used, on whichever device that was. A side just chosen
    // on Welcome wins (the Code screen has already shown it).
    if (!intent && signedIn.lastActiveMode) setActiveMode(signedIn.lastActiveMode)
    setMe(signedIn)
    setStatus("signedIn")
  }, [])

  const signOut = useCallback(async () => {
    await revokePushDevice().catch(() => {})
    await clearSession()
    // Nothing cached for this user may show up for the next one.
    queryClient.clear()
    clearActiveMode()
    setMe(null)
    setDraft({ email: "" })
    setStatus("signedOut")
  }, [])

  const userId = status === "signedIn" ? me?.id : undefined
  useEffect(() => {
    if (!userId) return
    return watchPushDevice((pushStatus) => {
      queryClient.setQueryData(pushDeviceOptions(userId).queryKey, pushStatus)
    })
  }, [userId])

  const refreshMe = useCallback(async () => {
    setMe(await authApi.me())
  }, [])

  const value = useMemo(
    () => ({ status, me, draft, setDraft, signIn, signOut, refreshMe }),
    [status, me, draft, signIn, signOut, refreshMe],
  )

  return <SessionContext value={value}>{children}</SessionContext>
}

export function useSession() {
  const value = use(SessionContext)
  if (!value) throw new Error("useSession must be used inside SessionProvider")
  return value
}

export function errorMessage(caught: unknown, fallback: string) {
  return caught instanceof Error && caught.message ? caught.message : fallback
}
