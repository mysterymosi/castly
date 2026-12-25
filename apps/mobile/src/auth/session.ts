import * as SecureStore from "expo-secure-store"
import { Platform } from "react-native"
import type { Me, Session } from "@workspace/schema"

import { authApi } from "@/auth/client"
import { setTokenSource } from "@/auth/token"
import { isUnauthorized } from "@/trpc/client"

const KEY = "castly.session"
const ME_KEY = "castly.me"
/** Renew this long before the access token expires, so a request never carries a dead one. */
const RENEW_LEEWAY_MS = 90_000
/** How long signing out waits for the server before finishing on the device alone. */
const SIGN_OUT_TIMEOUT_MS = 3000

const memory = new Map<string, string>()
type StoredSession = Session & { expiresAt?: number }

let current: StoredSession | null = null
let refreshInFlight: Promise<void> | undefined
const endedListeners = new Set<() => void>()

async function read(key: string) {
  if (Platform.OS === "web") return memory.get(key) ?? null
  return SecureStore.getItemAsync(key)
}

async function write(key: string, value: string) {
  if (Platform.OS === "web") {
    memory.set(key, value)
    return
  }
  await SecureStore.setItemAsync(key, value)
}

async function remove(key: string) {
  if (Platform.OS === "web") {
    memory.delete(key)
    return
  }
  await SecureStore.deleteItemAsync(key)
}

export async function saveSession(session: Session) {
  current = { ...session, expiresAt: Date.now() + session.expiresIn * 1000 }
  await write(KEY, JSON.stringify(current))
}

export async function clearSession() {
  current = null
  await Promise.all([remove(KEY), remove(ME_KEY)])
}

/** Ends the session on the server if it answers in time, and on this device either way. */
export async function signOutSession() {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), SIGN_OUT_TIMEOUT_MS)
  await authApi.signOut(controller.signal).catch(() => {})
  clearTimeout(timeout)
  await clearSession()
}

/** Runs when the server refuses to renew the session, not when the user signs out. */
export function onSessionEnded(listener: () => void) {
  endedListeners.add(listener)
  return () => {
    endedListeners.delete(listener)
  }
}

async function endSession() {
  await clearSession()
  for (const listener of endedListeners) listener()
}

async function renew(session: StoredSession) {
  let next: Session
  try {
    next = await authApi.refresh(session.refreshToken)
  } catch (error) {
    // Only the server's refusal ends a session. No signal or an outage leaves it to try again.
    if (isUnauthorized(error) && current === session) await endSession()
    throw error
  }
  // The user may have signed out, or in as someone else, while this ran.
  if (current === session) await saveSession(next)
}

/**
 * Spends the stored refresh token once. Supabase rotates refresh tokens and treats a second use as
 * theft, so API calls, startup and Realtime must all share one renewal.
 */
function refreshSession(session: StoredSession) {
  refreshInFlight ??= renew(session).finally(() => { refreshInFlight = undefined })
  return refreshInFlight
}

/** Shares the app session with Realtime, renewed before it expires. Throws if renewal fails. */
export async function getRealtimeAccessToken() {
  if (current && (current.expiresAt ?? 0) <= Date.now() + RENEW_LEEWAY_MS) {
    await refreshSession(current)
  }
  return current?.accessToken ?? null
}

// An API call still goes out if renewal fails, so its own error is the one the screen shows.
setTokenSource(() => getRealtimeAccessToken().catch(() => current?.accessToken ?? null))

/** Loads the signed-in user and keeps a copy, so the app can open without a connection. */
export async function fetchMe() {
  const me = await authApi.me()
  if (current) await write(ME_KEY, JSON.stringify(me))
  return me
}

/**
 * The user of the stored session, or null when there is none or the server refused it. When the
 * server can't be reached this is the last known user, with `verified: false`: call it again later.
 * Throws if there is a session but no known user yet; the session is kept.
 */
export async function currentUser(): Promise<{ me: Me; verified: boolean } | null> {
  if (!current) {
    const raw = await read(KEY)
    if (!raw) return null
    current ??= JSON.parse(raw) as StoredSession
  }
  try {
    return { me: await fetchMe(), verified: true }
  } catch (error) {
    if (!current) return null
    try {
      if (!isUnauthorized(error)) throw error
      // The device clock can be wrong about expiry: renew once on the server's word.
      await refreshSession(current)
      return { me: await fetchMe(), verified: true }
    } catch (retryError) {
      if (!current) return null
      const known = await read(ME_KEY)
      if (!known) throw retryError
      return { me: JSON.parse(known) as Me, verified: false }
    }
  }
}
