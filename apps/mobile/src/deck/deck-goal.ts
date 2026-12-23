import { useSyncExternalStore } from "react"

import { persistentKv } from "@/media/persistent-kv"

/** The shortlist goals a booker can pick; null is no goal. */
export const DECK_GOAL_CHOICES = [5, 10, 20] as const

/**
 * How many talents the booker wants to shortlist per deck session: set in Settings, applied to
 * every session the deck opens (`deck.start`'s `goalCount`) and to the open one when it changes.
 * A device setting, persisted, like data saver.
 */
const KEY = "deck.goal"

const listeners = new Set<() => void>()
let goal: number | null | undefined

function read(): number | null {
  if (goal === undefined) {
    const stored = Number(persistentKv().getString(KEY))
    goal = Number.isInteger(stored) && stored > 0 ? stored : null
  }
  return goal
}

export function setDeckGoal(next: number | null) {
  goal = next
  persistentKv().set(KEY, next === null ? "" : String(next))
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useDeckGoal(): number | null {
  return useSyncExternalStore(subscribe, read, read)
}

/** The current goal outside React, for the moment a session opens. */
export const deckGoal = read
