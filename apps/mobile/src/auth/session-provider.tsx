import type { Me, Session } from "@workspace/schema"
import { focusManager, onlineManager } from "@tanstack/react-query"
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react"

import { authApi } from "@/auth/client"
import { currentUser, fetchMe, onSessionEnded, saveSession, signOutSession } from "@/auth/session"
import { clearActiveMode, setActiveMode } from "@/mode/mode-store"
import { pushDeviceOptions } from "@/notification/device-query"
import { revokePushDevice, watchPushDevice } from "@/notification/push"
import { needsFirstSetup } from "@/onboarding/first-setup"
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
  /** Just signed up on this side with its setup still to do: the app opens there, once. */
  firstSetup: AccountMode | null
  /** Called as that setup opens, so nothing opens it a second time. */
  firstSetupOpened: () => void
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
  const [firstSetup, setFirstSetup] = useState<AccountMode | null>(null)

  /** The stored session still needs the server's word: at launch, and after opening offline. */
  const [unverified, setUnverified] = useState(true)

  useEffect(() => {
    if (!unverified) return
    let cancelled = false
    const restore = () => {
      currentUser()
        .then((user) => {
          if (cancelled) return
          setMe(user?.me ?? null)
          setStatus(user ? "signedIn" : "signedOut")
          setUnverified(user?.verified === false)
        })
        .catch(() => {
          // Unreachable, with no known user to open as. The session is kept for the next try.
          if (!cancelled) setStatus("signedOut")
        })
    }
    restore()
    const stopOnline = onlineManager.subscribe((online) => { if (online) restore() })
    const stopFocus = focusManager.subscribe((focused) => { if (focused) restore() })
    return () => {
      cancelled = true
      stopOnline()
      stopFocus()
    }
  }, [unverified])

  /** Drops everything held for this user, so none of it shows up for the next one. */
  const forgetUser = useCallback(() => {
    queryClient.clear()
    clearActiveMode()
    setMe(null)
    setDraft({ email: "" })
    setFirstSetup(null)
    setUnverified(false)
    setStatus("signedOut")
  }, [])

  useEffect(() => onSessionEnded(forgetUser), [forgetUser])

  const signIn = useCallback(async (session: Session, intent?: AccountMode) => {
    await saveSession(session)
    // Best effort: if it fails, that side's own screen still offers to turn the mode on.
    if (intent) await authApi.enableMode(intent).catch(() => {})
    const signedIn = await fetchMe()
    const setup = intent && (await needsFirstSetup(intent)) ? intent : null
    // Open on the side the account last used, on whichever device that was. A side just chosen
    // on Welcome wins (the Code screen has already shown it).
    if (!intent && signedIn.lastActiveMode) setActiveMode(signedIn.lastActiveMode)
    setMe(signedIn)
    setFirstSetup(setup)
    setUnverified(false)
    setStatus("signedIn")
  }, [])

  const firstSetupOpened = useCallback(() => setFirstSetup(null), [])

  const signOut = useCallback(async () => {
    await revokePushDevice().catch(() => {})
    await signOutSession()
    forgetUser()
  }, [forgetUser])

  const userId = status === "signedIn" ? me?.id : undefined
  useEffect(() => {
    if (!userId) return
    return watchPushDevice((pushStatus) => {
      queryClient.setQueryData(pushDeviceOptions(userId).queryKey, pushStatus)
    })
  }, [userId])

  const refreshMe = useCallback(async () => {
    setMe(await fetchMe())
  }, [])

  const value = useMemo(
    () => ({ status, me, draft, setDraft, firstSetup, firstSetupOpened, signIn, signOut, refreshMe }),
    [status, me, draft, firstSetup, firstSetupOpened, signIn, signOut, refreshMe],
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
