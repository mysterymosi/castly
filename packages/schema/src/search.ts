import { z } from "zod"

import { roleRequirementsSchema } from "./project"

const ids = (max: number) => z.array(z.uuid()).min(1).max(max)

/**
 * Shared by deck, explicit search and counts. Lists match any value in the list. Separate
 * fields must all match. Attribute values use the same shapes as role requirements.
 */
export const talentFiltersSchema = z.object({
  categoryIds: ids(20).optional(),
  cityIds: ids(50).optional(),
  regions: z.array(z.string().trim().min(1).max(64)).min(1).max(20).optional(),
  skillIds: ids(30).optional(),
  languageIds: ids(30).optional(),
  accentIds: ids(30).optional(),
  rateDayMax: z.number().min(0).max(9_999_999_999.99).optional(),
  hasShowreel: z.literal(true).optional(),
  minCredits: z.number().int().min(1).max(500).optional(),
  attributes: roleRequirementsSchema.optional(),
}).strict()

export type TalentFilters = z.infer<typeof talentFiltersSchema>

const searchScopeInput = z.object({
  roleId: z.uuid().nullable().default(null),
  filters: talentFiltersSchema.default({}),
})

export const searchCountInput = searchScopeInput.default({ roleId: null, filters: {} })
export const searchCountSchema = z.object({ count: z.number().int().nonnegative() })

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

export const searchQuerySchema = z.object({
  talentIds: z.array(z.uuid()),
  /** Pass back as `cursor` for the next page; null on the last page. */
  nextCursor: z.string().nullable(),
})
