import { z } from "zod"

import { bookerVerticalSchema, projectTypeSchema } from "./booker"

const MONEY_MAX = 9_999_999_999.99 // numeric(12, 2)

const nameSchema = z.string().trim().min(1).max(120)
const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

/** Blank or whitespace is not a brief: it becomes null, never an empty string (PRD §7.3.1). */
const briefSchema = z
  .string()
  .trim()
  .max(5000)
  .nullable()
  .transform((value) => (value ? value : null))

/**
 * One requirement per attribute definition key. The shape must suit the attribute's data type —
 * checked by the API against `attribute_definitions`: number → `{ min?, max? }`;
 * select / multi_select / text → `{ anyOf }` (select values must be listed options);
 * boolean → `{ equals }`.
 */
export const roleRequirementSchema = z.union([
  z
    .object({ min: z.number().optional(), max: z.number().optional() })
    .strict()
    .refine((r) => r.min !== undefined || r.max !== undefined, "Give a minimum or a maximum")
    .refine(
      (r) => r.min === undefined || r.max === undefined || r.min <= r.max,
      "Minimum must not exceed maximum",
    ),
  z.object({ anyOf: z.array(z.string().trim().min(1).max(80)).min(1).max(20) }).strict(),
  z.object({ equals: z.boolean() }).strict(),
])

export const roleRequirementsSchema = z
  .record(z.string().regex(/^[a-z][a-z0-9_]{0,63}$/), roleRequirementSchema)
  .refine((r) => Object.keys(r).length <= 30, "At most 30 requirements")

const roleFieldsSchema = z
  .object({
    name: nameSchema,
    brief: briefSchema,
    categoryId: z.uuid().nullable(),
    /** Where the work is. Left out of an update, the saved city stays. */
    cityId: z.uuid().nullable().optional(),
    shootStartsOn: isoDateSchema.nullable(),
    shootEndsOn: isoDateSchema.nullable(),
    rateMin: z.number().min(0).max(MONEY_MAX).nullable(),
    rateMax: z.number().min(0).max(MONEY_MAX).nullable(),
    requirements: roleRequirementsSchema.default({}),
  })
  .refine(
    (r) => r.shootStartsOn === null || r.shootEndsOn === null || r.shootEndsOn >= r.shootStartsOn,
    { message: "The shoot must end on or after it starts", path: ["shootEndsOn"] },
  )
  .refine((r) => r.rateMin === null || r.rateMax === null || r.rateMax >= r.rateMin, {
    message: "Maximum rate must not be below the minimum",
    path: ["rateMax"],
  })

/** Why ops took a role off the open-roles board. */
export const boardRemovalReasonSchema = z.enum(["fee_solicitation", "prohibited_question", "policy_breach"])

export const roleSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  name: z.string(),
  brief: z.string().nullable(),
  categoryId: z.uuid().nullable(),
  categoryName: z.string().nullable(),
  cityId: z.uuid().nullable(),
  cityName: z.string().nullable(),
  shootStartsOn: z.string().nullable(),
  shootEndsOn: z.string().nullable(),
  rateMin: z.number().nullable(),
  rateMax: z.number().nullable(),
  rateCurrency: z.string(),
  requirements: z.record(z.string(), roleRequirementSchema),
  /** On the open-roles board. Off by default; only `role.publish` turns it on. */
  isPublished: z.boolean(),
  /** The last shoot day has passed, so talent can't see the role even while it is published. */
  shootOver: z.boolean().default(false),
  /** Set when ops removed the role from the board; the booker cannot publish it until ops allow it. */
  /** An installed app reads a reason added after it shipped as a general breach. */
  boardRemoval: boardRemovalReasonSchema.catch("policy_breach").nullable(),
  /** The booker's shortlist for this role, once the deck has made one. */
  shortlistId: z.uuid().nullable(),
  /** Talents on that shortlist. */
  shortlistedCount: z.number().int(),
  /** Mutual interests (matches) for this role. */
  matchCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const projectStatusSchema = z.enum(["active", "archived"])

export const projectSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  type: projectTypeSchema.nullable(),
  status: projectStatusSchema,
  roleCount: z.number().int(),
  /** Distinct talents shortlisted across the project's roles. */
  shortlistedCount: z.number().int(),
  /** Mutual interests (matches) across the project's roles. */
  matchCount: z.number().int(),
  /** The earliest shoot date among the project's roles. */
  shootStartsOn: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const projectDetailSchema = projectSummarySchema.extend({
  roles: z.array(roleSchema),
})

/** `project.list`: active projects by default, newest first. */
export const listProjectsInput = z
  .object({ includeArchived: z.boolean().default(false) })
  .default({ includeArchived: false })

export const projectListSchema = z.object({ projects: z.array(projectSummarySchema) })

export const projectIdInput = z.object({ projectId: z.uuid() })

export const createProjectInput = z.object({
  name: nameSchema,
  type: projectTypeSchema.nullable().default(null),
})

export const updateProjectInput = z.object({
  projectId: z.uuid(),
  name: nameSchema,
  type: projectTypeSchema.nullable(),
})

/** Creates a role, always off the board. There is deliberately no `isPublished` field. */
export const createRoleInput = z.object({ projectId: z.uuid() }).and(roleFieldsSchema)

/** Full replace of a role's fields. There is deliberately no `isPublished` field. */
export const updateRoleInput = z.object({ roleId: z.uuid() }).and(roleFieldsSchema)

export const roleIdInput = z.object({ roleId: z.uuid() })

/** Choices for the role form: active categories and the attributes requirements may use. */
export const roleFormOptionsSchema = z.object({
  categories: z.array(z.object({ id: z.uuid(), slug: z.string(), name: z.string() })),
  cities: z.array(z.object({ id: z.uuid(), slug: z.string(), name: z.string() })),
  attributes: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      dataType: z.enum(["text", "number", "boolean", "select", "multi_select"]),
      tier: z.enum(["standard", "sensitive"]),
      options: z.array(z.string()).nullable(),
    }),
  ),
})

/**
 * A published role as talent sees it (PRD §7.4). Never add the booker, company or project name, or
 * the requirements: those can expose a confidential casting or a sensitive attribute.
 */
export const openRoleSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  brief: z.string(),
  categoryId: z.uuid(),
  categoryName: z.string(),
  cityId: z.uuid(),
  cityName: z.string(),
  shootStartsOn: z.string().nullable(),
  shootEndsOn: z.string().nullable(),
  rateMin: z.number().nullable(),
  rateMax: z.number().nullable(),
  rateCurrency: z.string(),
  /** The booker holds a current professional approval. */
  bookerVerified: z.boolean(),
  publishedAt: z.string(),
  /**
   * Whether this talent has raised a hand, can, or can't because the role is outside their
   * categories: the role's deck only holds talent in its category.
   */
  hand: z.enum(["available", "raised", "other_category"]),
})

/** The talent's allowance over any 7 days. `nextAt` is when one frees up, once none are left. */
export const raiseAllowanceSchema = z.object({
  cap: z.number().int(),
  left: z.number().int(),
  nextAt: z.iso.datetime().nullable(),
})

/** `openRole.raiseHand` */
export const raiseHandOutput = z.object({ raises: raiseAllowanceSchema })

/** Where a page of the board left off: the last role's publish time and id. */
export const openRoleCursorSchema = z.object({ publishedAt: z.iso.datetime(), roleId: z.uuid() })

/** `openRole.browse`: the talent's own categories and city unless they widen either. */
export const browseOpenRolesInput = z
  .object({
    categories: z.enum(["mine", "all"]).default("mine"),
    location: z.enum(["mine", "anywhere"]).default("mine"),
    cursor: openRoleCursorSchema.optional(),
    limit: z.number().int().min(1).max(50).default(20),
  })
  .prefault({})

export const openRoleListSchema = z.object({
  roles: z.array(openRoleSchema),
  nextCursor: openRoleCursorSchema.nullable(),
  raises: raiseAllowanceSchema,
  /** What "mine" stands for. An unset city or no categories means that filter does nothing. */
  mine: z.object({ categories: z.array(z.string()), city: z.string().nullable() }),
})

/**
 * `openRole.whosHiring`: how many verified bookers of each kind used Castly this week. Totals only,
 * so a talent can see demand without learning who to contact (PRD §7.4).
 */
export const whosHiringSchema = z.object({
  verticals: z.array(z.object({ vertical: bookerVerticalSchema, active: z.number().int().positive() })),
})

/** `admin.openRoles.unpublish` */
export const removeOpenRoleInput = z.object({ roleId: z.uuid(), reason: boardRemovalReasonSchema })

/** `admin.openRoles.list` */
export const adminOpenRolesInput = z.object({
  view: z.enum(["published", "removed"]),
  page: z.number().int().nonnegative().max(10_000).default(0),
})

/** A brief as ops reviews it. Leaves out the project name, which can name a confidential casting. */
export const adminOpenRoleSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  brief: z.string().nullable(),
  categoryName: z.string().nullable(),
  cityName: z.string().nullable(),
  booker: z.object({
    id: z.uuid(),
    email: z.string().nullable(),
    companyName: z.string().nullable(),
    verified: z.boolean(),
  }),
  /** Null once removed. */
  publishedAt: z.iso.datetime().nullable(),
  /** The booker changed the role while it was on the board, so an earlier check may not hold. */
  editedSincePublish: z.boolean(),
  /** False for a published role talent can't see now: its shoot is over or its booker is suspended. */
  visible: z.boolean(),
  removal: z
    .object({
      reason: boardRemovalReasonSchema,
      removedAt: z.iso.datetime(),
      removedBy: z.string().nullable(),
    })
    .nullable(),
})

export const adminOpenRolesSchema = z.object({ entries: z.array(adminOpenRoleSchema), hasMore: z.boolean() })

export type OpenRole = z.infer<typeof openRoleSchema>
export type OpenRoleList = z.infer<typeof openRoleListSchema>
export type WhosHiring = z.infer<typeof whosHiringSchema>
export type RaiseAllowance = z.infer<typeof raiseAllowanceSchema>
export type AdminOpenRole = z.infer<typeof adminOpenRoleSchema>
export type AdminOpenRoles = z.infer<typeof adminOpenRolesSchema>
export type BoardRemovalReason = z.infer<typeof boardRemovalReasonSchema>
export type RoleRequirement = z.infer<typeof roleRequirementSchema>
export type RoleRequirements = z.infer<typeof roleRequirementsSchema>
export type Role = z.infer<typeof roleSchema>
export type ProjectSummary = z.infer<typeof projectSummarySchema>
export type ProjectDetail = z.infer<typeof projectDetailSchema>
export type RoleFormOptions = z.infer<typeof roleFormOptionsSchema>
export type CreateRoleInput = z.input<typeof createRoleInput>
export type UpdateRoleInput = z.input<typeof updateRoleInput>
