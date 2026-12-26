/** `ranking_weights.key` for how many hands a talent can raise in any 7 days (PRD §7.4). */
export const RAISE_WEEKLY_CAP_KEY = "raise_weekly_cap"
export const DEFAULT_RAISE_WEEKLY_CAP = 5

/** The stored cap, or the default when it is missing or not a whole number of at least 1. */
export function raiseWeeklyCapFromRows(rows: readonly { key: string; value: number }[]): number {
  const value = rows.find((row) => row.key === RAISE_WEEKLY_CAP_KEY)?.value
  return value !== undefined && Number.isInteger(value) && value >= 1 ? value : DEFAULT_RAISE_WEEKLY_CAP
}
