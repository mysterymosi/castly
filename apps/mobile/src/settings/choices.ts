import { DECK_GOAL_CHOICES } from "@/deck/deck-goal"
import type { AppearancePreference } from "@/theme/appearance"

export type Choice<T> = { value: T; label: string; subtitle?: string }

export const appearanceChoices: Choice<AppearancePreference>[] = [
  { value: "system", label: "System", subtitle: "Follows your phone" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
]

export const goalChoices: Choice<number | null>[] = [
  { value: null, label: "No goal" },
  ...DECK_GOAL_CHOICES.map((n) => ({ value: n, label: `${n} talents` })),
]

/** The current value of each choice setting, for its row in Settings. */
export function appearanceLabel(value: AppearancePreference) {
  return appearanceChoices.find((c) => c.value === value)?.label ?? "System"
}

export function goalLabel(value: number | null) {
  return value === null ? "No goal" : String(value)
}
