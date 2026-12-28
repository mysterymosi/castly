import type { DeckGoal, DeckSwipeDirection } from "@workspace/schema"

/** A shortlist goal the booker has just met, and the list to review. */
export type GoalReached = { sessionId: string; target: number; shortlistId: string }

/**
 * Finds the swipe that meets the session's goal. Each goal counts once per session: undoing and
 * reaching it again stays quiet, but raising it gives a new one to reach.
 */
export function goalTracker() {
  const seen = new Set<string>()
  return (
    sessionId: string,
    direction: DeckSwipeDirection,
    { goal, shortlistId }: { goal: DeckGoal; shortlistId: string | null },
  ): GoalReached | null => {
    const { target, shortlisted } = goal
    if (direction !== "interest" || target === null || shortlisted !== target || !shortlistId) return null
    const key = `${sessionId}:${target}`
    if (seen.has(key)) return null
    seen.add(key)
    return { sessionId, target, shortlistId }
  }
}
