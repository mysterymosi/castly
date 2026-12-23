import { persistentKv } from "@/media/persistent-kv"

/**
 * Which side of Castly the app is showing: the talent studio or the booker deck. The device copy
 * of the choice; the account keeps its own (`me.lastActiveMode`), which seeds this one at sign-in
 * so a new device opens on the side last used. Kept free of the session so the session can seed
 * and clear it.
 */
export type ActiveMode = "talent" | "booker"

const KEY = "app.activeMode"

const listeners = new Set<() => void>()
let stored: ActiveMode | null | undefined

export function readStoredMode(): ActiveMode | null {
  if (stored === undefined) {
    const raw = persistentKv().getString(KEY)
    stored = raw === "talent" || raw === "booker" ? raw : null
  }
  return stored
}

function write(mode: ActiveMode | null) {
  stored = mode
  if (mode) persistentKv().set(KEY, mode)
  else persistentKv().remove(KEY)
  for (const listener of listeners) listener()
}

/** Shows `mode` on this device. Doesn't tell the account: see `enterMode` for a user's switch. */
export function setActiveMode(mode: ActiveMode) {
  write(mode)
}

/** At sign-out: the next person on this device mustn't open on this one's side. */
export function clearActiveMode() {
  write(null)
}

export function subscribeStoredMode(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
