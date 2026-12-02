import { z } from "zod"

import { roleRequirementsSchema } from "./project"
import { availabilityMonthSchema } from "./talent/studio"

const ids = (max: number) => z.array(z.uuid()).min(1).max(max)

/**
 * Shared by deck, explicit search and counts. Lists match any value in the list. Separate
 * fields must all match. Attribute values use the same shapes as role requirements.
 */
export const talentFiltersSchema = z.object({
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
export const searchCountSchema = z.object({ count: z.number().int().nonnegative() })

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
