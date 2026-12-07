import { z } from "zod"

import { roleRequirementSchema } from "./project"

/**
 * Repeat flags compare a page's entries with the booker's applied uses this many days either
 * side, which bounds the scan however long a booker's history grows.
 */
export const SENSITIVE_AUDIT_REPEAT_WINDOW_DAYS = 180

export const adminSensitiveAuditInput = z.object({
  bookerId: z.uuid().optional(),
  roleId: z.uuid().optional(),
  cursor: z.uuid().optional(),
  limit: z.number().int().min(1).max(50).default(30),
}).default({ limit: 30 })

/**
 * One stored preference. Rows outlive changes to `roleRequirementSchema`, so a value that no
 * longer fits it is returned as its raw JSON rather than failing the whole page.
 */
export const sensitiveAuditPreferenceSchema = z.union([
  roleRequirementSchema,
  z.object({ unrecognised: z.string() }).strict(),
])
export const sensitiveAuditAttributesSchema = z.record(z.string(), sensitiveAuditPreferenceSchema)

export const adminSensitiveAuditSchema = z.object({
  entries: z.array(z.object({
    id: z.uuid(),
    bookerId: z.uuid(),
    bookerEmail: z.string().nullable(),
    companyName: z.string().nullable(),
    roleId: z.uuid(),
    roleName: z.string().nullable(),
    projectId: z.uuid().nullable(),
    projectName: z.string().nullable(),
    attributes: sensitiveAuditAttributesSchema,
    resultCount: z.number().int().nonnegative(),
    resultCountIsLowerBound: z.boolean(),
    source: z.enum(["search.query", "search.count", "deck.start", "deck.refill", "admin.deck.run"]),
    actorId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
    /**
     * Preferences this booker applied in two or more projects. For a choice list, `choices` are
     * the choices that recur (overlap, not an identical list); for a range or yes/no it is empty
     * and the attribute itself recurs.
     */
    repeatedPreferences: z.array(z.object({
      key: z.string(),
      projectCount: z.number().int().min(2),
      choices: z.array(z.string()),
    })),
  })),
  nextCursor: z.uuid().nullable(),
})

export type AdminSensitiveAuditInput = z.output<typeof adminSensitiveAuditInput>
export type AdminSensitiveAuditEntry = z.output<typeof adminSensitiveAuditSchema>["entries"][number]
