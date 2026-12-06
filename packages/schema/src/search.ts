import { z } from "zod"

import { roleRequirementsSchema } from "./project"
import { availabilityMonthSchema } from "./talent/studio"

const ids = (max: number) => z.array(z.uuid()).min(1).max(max)
export const SEARCH_QUERY_MAX_LENGTH = 200

/**
 * Words a keyword query may not contain, because free text is always a hard filter and the 8.4
 * rule allows no hard filter on complexion, ethnicity, gender or body measurements (they are
 * scoring-only preferences on a briefed role). Matched as whole words, with accents and case
 * ignored, whether included or excluded. Deliberately narrow: ambiguous words (light, deep,
 * black) and language names (Yoruba, Igbo) stay searchable. This is a guard against direct
 * misuse, not a classifier, so synonyms can still get through.
 */
export const SEARCH_QUERY_SENSITIVE_TERMS: readonly string[] = [
  "complexion", "complexioned", "skin", "skinned", "skintone", "albino", "albinism", "melanin",
  "ethnicity", "ethnic", "race", "racial", "caucasian", "tribe", "tribal",
  "gender", "male", "males", "female", "females", "nonbinary", "transgender",
  "bust", "busty", "waist", "hips", "curvy", "measurements",
]
const sensitiveTerms = new Set(SEARCH_QUERY_SENSITIVE_TERMS)

/** A query's words, lowercased and without accents, roughly as Postgres's parser splits them. */
export function searchQueryWords(query: string) {
  return query.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

/** The first word of `query` that keyword search refuses, if any. */
export function sensitiveSearchTerm(query: string) {
  return searchQueryWords(query).find((word) => sensitiveTerms.has(word))
}

/**
 * Whether the last word of a query is still being typed and so should also match as a prefix:
 * the query ends in a letter or digit, and that word is not excluded, not the `or` operator,
 * and not the start of a refused word (so "albi" can't reach "albino").
 */
export function searchQueryPrefixesLastWord(query: string) {
  if (!/[\p{L}\p{N}]$/u.test(query)) return false
  const quotes = query.split('"').length - 1
  const negated = quotes % 2 === 1
    ? query[query.lastIndexOf('"') - 1] === "-"
    : /(^|\s)-[^\s]*$/u.test(query)
  const last = searchQueryWords(query).at(-1)
  if (negated || !last || last === "or") return false
  return !SEARCH_QUERY_SENSITIVE_TERMS.some((term) => term.startsWith(last))
}

const keywordQuerySchema = z.string().trim().max(SEARCH_QUERY_MAX_LENGTH)
  .refine((value) => sensitiveSearchTerm(value) === undefined, {
    message: "Keywords can’t search complexion, ethnicity, gender or body terms. Set those as preferences on a briefed role.",
  })
  // Nothing to search for (blank, or only punctuation such as "-" while typing): no query at all.
  .transform((value) => (/[\p{L}\p{N}]/u.test(value) ? value : undefined))

/**
 * Shared by deck, explicit search and counts. Lists match any value in the list. Separate
 * fields must all match. Attribute values use the same shapes as role requirements.
 */
export const talentFiltersSchema = z.object({
  query: keywordQuerySchema.optional(),
  categoryIds: ids(20).optional(),
  cityIds: ids(50).optional(),
  regions: z.array(z.string().trim().min(1).max(64)).min(1).max(20).optional(),
  radius: z.object({ cityId: z.uuid(), km: z.number().int().min(1).max(1000) }).strict().optional(),
  willingToTravel: z.literal(true).optional(),
  availabilityMonths: z.array(availabilityMonthSchema).min(1).max(12).optional(),
  idVerified: z.literal(true).optional(),
  skillIds: ids(30).optional(),
  languageIds: ids(30).optional(),
  accentIds: ids(30).optional(),
  rateDayMax: z.number().min(0).max(9_999_999_999.99).optional(),
  rateDayMin: z.number().min(0).max(9_999_999_999.99).optional(),
  hasShowreel: z.literal(true).optional(),
  minCredits: z.number().int().min(1).max(500).optional(),
  attributes: roleRequirementsSchema.optional(),
}).strict().refine(
  ({ rateDayMin, rateDayMax }) => rateDayMin === undefined || rateDayMax === undefined || rateDayMin <= rateDayMax,
  { path: ["rateDayMax"], message: "Maximum rate must be at least the minimum" },
)

export type TalentFilters = z.infer<typeof talentFiltersSchema>

const searchScopeInput = z.object({
  roleId: z.uuid().nullable().default(null),
  filters: talentFiltersSchema.default({}),
})

export const searchCountInput = searchScopeInput.default({ roleId: null, filters: {} })
/** Live counts stop here: a pool this large or larger shows as `broadSearchCount`. */
export const BROAD_SEARCH_COUNT_MIN = 1_000
export const broadSearchCount = "1,000+"
export const searchCountSchema = z.object({ count: z.union([z.number().int().nonnegative(), z.literal(broadSearchCount)]) })

export const savedFilterNameSchema = z.string().trim().min(1, "Enter a name").max(80)
export const savedFilterIdInput = z.object({ id: z.uuid() })
export const savedFilterSchema = savedFilterIdInput.extend({
  name: savedFilterNameSchema,
  filters: talentFiltersSchema,
})
export type SavedFilter = z.infer<typeof savedFilterSchema>

/**
 * A listed set. `filters` is null when the stored criteria no longer fit today's filter schema;
 * such a set can still be renamed, replaced or deleted, just not loaded.
 */
export const savedFilterListItemSchema = savedFilterIdInput.extend({
  name: savedFilterNameSchema,
  filters: talentFiltersSchema.nullable(),
})
export type SavedFilterListItem = z.infer<typeof savedFilterListItemSchema>

const savedFilterContext = z.object({ roleId: z.uuid().nullable().default(null) })
export const createSavedFilterInput = savedFilterContext.extend({
  name: savedFilterNameSchema,
  filters: talentFiltersSchema,
}).strict()
export const updateSavedFilterInput = savedFilterContext.extend({
  id: z.uuid(),
  name: savedFilterNameSchema.optional(),
  filters: talentFiltersSchema.optional(),
  /**
   * With `filters`: attribute keys the booker couldn't edit here (unavailable for this role or
   * these categories). The stored set's values for them are kept rather than dropped.
   */
  keepAttributes: z.array(z.string().max(64)).max(30).optional(),
  /**
   * With `filters`: sent by clients that edit keywords, so `filters` without a query clears it.
   * Without it a stored query is kept, so builds from before keyword search can't drop one.
   */
  replacesQuery: z.literal(true).optional(),
}).strict().refine(({ name, filters }) => name !== undefined || filters !== undefined, "Provide a name or filters")

const option = z.object({ id: z.uuid(), name: z.string() })
export const searchFilterOptionsInput = z.object({ roleId: z.uuid().nullable().default(null) }).default({ roleId: null })

export const searchFilterOptionsSchema = z.object({
  categories: z.array(option.extend({ kind: z.enum(["on_camera", "crew", "production", "events"]) })),
  cities: z.array(option.extend({ supportsRadius: z.boolean() })),
  skills: z.array(option),
  languages: z.array(option),
  accents: z.array(option),
  sensitiveAllowed: z.boolean(),
  attributes: z.array(z.object({
    key: z.string(),
    label: z.string(),
    tier: z.enum(["standard", "sensitive"]),
    dataType: z.enum(["text", "number", "boolean", "select", "multi_select"]),
    options: z.array(z.string()).nullable(),
    /** Categories the attribute describes. Empty means every category. */
    appliesToCategoryIds: z.array(z.uuid()),
  })),
})

export type SearchFilterOptions = z.infer<typeof searchFilterOptionsSchema>

/**
 * Where the next page starts: the last row's quality score and talent id, in the order results
 * are sorted. Keyset paging costs the same on every page, and talents joining or leaving the
 * pool don't shift later pages the way an offset does. A talent whose own score moves past the
 * cursor between pages can still appear twice or not at all. Treat the value as opaque.
 */
const searchCursorPattern = /^(-?\d{1,3}(?:\.\d{1,2})?)~([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/

export const searchCursorSchema = z.string().regex(searchCursorPattern, "Invalid page cursor")
  .transform((cursor) => {
    const [, qualityScore, talentId] = searchCursorPattern.exec(cursor)!
    return { qualityScore: qualityScore!, talentId: talentId! }
  })

export function searchCursor(row: { qualityScore: string; talentId: string }) {
  return `${row.qualityScore}~${row.talentId}`
}

export const searchQueryInput = searchScopeInput.extend({
  limit: z.number().int().min(1).max(100).default(30),
  cursor: searchCursorSchema.nullable().default(null),
}).default({ roleId: null, filters: {}, limit: 30, cursor: null })

/**
 * One page of matches, best quality first. Hiding a rate never moves a talent down the list: the
 * order is the same whether a rate is visible or not, and only `rateOnRequest` differs.
 */
export const searchQuerySchema = z.object({
  results: z.array(z.object({
    talentId: z.uuid(),
    /**
     * The booker can't see a day rate for this talent: none is set, it is hidden, or it is for
     * verified bookers only and this booker isn't verified. Budget filters never exclude these;
     * show "Rate on request" instead of a price.
     */
    rateOnRequest: z.boolean(),
  })),
  /** Where the next page starts, or null on the last page. */
  nextCursor: z.string().nullable(),
})
