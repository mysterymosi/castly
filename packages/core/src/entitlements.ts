/** What a plan includes, by feature: a switch, or an amount where 0 means none. */
export type PlanGrants = Readonly<Record<string, boolean | number>>

/** The only place that says what a plan includes. Empty until M10 adds Castly Pro. */
export const PLANS: Readonly<Record<string, PlanGrants>> = {}

/**
 * Whether a feature is about open roles or raising a hand, which no plan may grant: it would
 * charge talent to be considered for a specific job (PRD §7.4, §3.3). Matches on words rather
 * than a list of names, so the same perk under a new name is refused too.
 */
export function isNeverSold(feature: string) {
  const words = feature
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .toLowerCase()
  return /(^|_)(rais(e|es|ed|ing)|hands?|open_?roles?)(_|$)/.test(words)
}

/**
 * Whether the user's plan includes `feature`. Every feature asks this and never compares plan
 * names itself (TECH_SPEC §17). `plans` is only passed by tests.
 */
export function can(user: { plan: string | null }, feature: string, plans: Readonly<Record<string, PlanGrants>> = PLANS): boolean {
  if (isNeverSold(feature) || user.plan === null || !Object.hasOwn(plans, user.plan)) return false
  const grants = plans[user.plan]!
  return Object.hasOwn(grants, feature) && Number(grants[feature]) > 0
}
