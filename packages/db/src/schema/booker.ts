import { sql } from "drizzle-orm"
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { primaryUuid, timestamptz } from "./columns.js"
import { users } from "./identity.js"
import { mediaAssets, talentProfiles } from "./talent.js"
import { categories, cities } from "./taxonomy.js"

/** PRD §6.2 "what kind of work do you do?". Adding a value is `ALTER TYPE … ADD VALUE`. */
export const bookerVertical = pgEnum("booker_vertical", [
  "casting_director",
  "producer",
  "director",
  "brand_or_agency",
  "event_planner",
  "photographer",
  "content_creator",
  "other",
])

/** The work a project is for; also a booker's typical project types. */
export const projectType = pgEnum("project_type", [
  "film",
  "tv",
  "commercial",
  "music_video",
  "theatre",
  "campaign",
  "event",
  "photoshoot",
  "content",
  "other",
])

/** TECH_SPEC §5.8 `verifications.tier`. Bookers start at `phone`; M7 raises it. */
export const verificationTier = pgEnum("verification_tier", ["phone", "id", "professional"])

export const projectStatus = pgEnum("project_status", ["active", "archived"])

/**
 * Cold-start deck mapping (PRD §7.2.3 item 1, TECH_SPEC §5.9): how strongly a vertical's default
 * deck leans toward a category, 0–1. Data, not code — ops edit it without a deploy, and ranking
 * reads it rather than branching on the vertical. A missing row means no preference (0).
 */
export const verticalCategoryWeights = pgTable(
  "vertical_category_weights",
  {
    bookerVertical: bookerVertical("booker_vertical").notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    weight: numeric("weight", { precision: 4, scale: 3 }).notNull(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.bookerVertical, table.categoryId] }),
    index("vertical_category_weights_category_id_idx").on(table.categoryId),
    index("vertical_category_weights_updated_by_idx").on(table.updatedBy),
    check("vertical_category_weights_range", sql`${table.weight} >= 0 AND ${table.weight} <= 1`),
  ],
)

export const bookerProfiles = pgTable(
  "booker_profiles",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    vertical: bookerVertical("vertical").notNull(),
    companyName: text("company_name"),
    /** Corporate Affairs Commission registration number; verified in M7. */
    cacNumber: text("cac_number"),
    cityId: uuid("city_id").references(() => cities.id, { onDelete: "set null" }),
    typicalProjectTypes: projectType("typical_project_types")
      .array()
      .notNull()
      .default(sql`'{}'::project_type[]`),
    /** Optional profile photo; initials stand in without one. Deleting the media clears it. */
    avatarMediaId: uuid("avatar_media_id").references(() => mediaAssets.id, { onDelete: "set null" }),
    verificationTier: verificationTier("verification_tier").notNull().default("phone"),
    /**
     * First request timestamp, still returned to older clients. Verification outcomes are in
     * `verifications`.
     */
    verificationRequestedAt: timestamptz("verification_requested_at"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("booker_profiles_city_id_idx").on(table.cityId),
    index("booker_profiles_avatar_media_id_idx").on(table.avatarMediaId),
  ],
)

/**
 * A booker's reusable filter set, independent of projects and roles. Names are unique per booker,
 * ignoring case. `filters` holds `TalentFilters` as validated when saved; the schema may have moved
 * on since, so readers parse it per row.
 */
export const savedFilters = pgTable(
  "saved_filters",
  {
    id: primaryUuid(),
    bookerId: uuid("booker_id")
      .notNull()
      .references(() => bookerProfiles.userId, { onDelete: "cascade" }),
    name: text("name").notNull(),
    filters: jsonb("filters").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("saved_filters_booker_name_unique").on(table.bookerId, sql`lower(${table.name})`),
    check("saved_filters_name_length", sql`char_length(btrim(${table.name})) between 1 and 80`),
    check("saved_filters_filters_object", sql`jsonb_typeof(${table.filters}) = 'object'`),
  ],
)

export const projects = pgTable(
  "projects",
  {
    id: primaryUuid(),
    bookerId: uuid("booker_id")
      .notNull()
      .references(() => bookerProfiles.userId, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: projectType("type"),
    status: projectStatus("status").notNull().default("active"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (table) => [
    // Default list: a booker's active projects, newest first. Also covers the FK.
    index("projects_booker_status_created_idx").on(
      table.bookerId,
      table.status,
      table.createdAt.desc(),
    ),
    check("projects_name_not_blank", sql`btrim(${table.name}) <> ''`),
  ],
)

/** Why ops took a role off the open-roles board. */
export const boardRemovalReason = pgEnum("board_removal_reason", [
  "fee_solicitation",
  /** Asks for something we never collect, such as religion or marital status (PRD §7.3.1). */
  "prohibited_question",
  "policy_breach",
])

export const roles = pgTable(
  "roles",
  {
    id: primaryUuid(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /**
     * The written brief. NULL when there is none — never empty or whitespace, so "has a brief"
     * (which M8 uses to allow sensitive filters) is simply `brief IS NOT NULL`.
     */
    brief: text("brief"),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    /** Where the work is. Not the booker's own city: a Lagos booker may shoot in Abuja. */
    cityId: uuid("city_id").references(() => cities.id, { onDelete: "set null" }),
    /** Structured brief keyed by attribute definition keys; soft ranking weights (TECH_SPEC §5.5). */
    requirements: jsonb("requirements")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    shootStartsOn: date("shoot_starts_on", { mode: "string" }),
    shootEndsOn: date("shoot_ends_on", { mode: "string" }),
    rateMin: numeric("rate_min", { precision: 12, scale: 2 }),
    rateMax: numeric("rate_max", { precision: 12, scale: 2 }),
    rateCurrency: text("rate_currency").notNull().default("NGN"),
    /** Drives the open-roles board. Opt-in per role: only `role.publish` turns it on. */
    isPublished: boolean("is_published").notNull().default(false),
    publishedAt: timestamptz("published_at"),
    /** Set when ops takes the role off the board. The booker cannot publish it until ops lift this. */
    boardRemovedAt: timestamptz("board_removed_at"),
    boardRemovedBy: uuid("board_removed_by").references(() => users.id, { onDelete: "set null" }),
    boardRemovalReason: boardRemovalReason("board_removal_reason"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("roles_project_id_idx").on(table.projectId),
    index("roles_category_id_idx").on(table.categoryId),
    index("roles_city_id_idx").on(table.cityId),
    // The board: published roles, newest first. NULLS FIRST matches a plain ORDER BY … DESC.
    index("roles_board_idx").on(table.publishedAt.desc().nullsFirst(), table.id.desc().nullsFirst()).where(sql`${table.isPublished}`),
    check("roles_name_not_blank", sql`btrim(${table.name}) <> ''`),
    check("roles_brief_not_blank", sql`${table.brief} IS NULL OR btrim(${table.brief}) <> ''`),
    check("roles_requirements_object", sql`jsonb_typeof(${table.requirements}) = 'object'`),
    check(
      "roles_shoot_window_order",
      sql`${table.shootStartsOn} IS NULL OR ${table.shootEndsOn} IS NULL OR ${table.shootEndsOn} >= ${table.shootStartsOn}`,
    ),
    check(
      "roles_rate_range",
      sql`(${table.rateMin} IS NULL OR ${table.rateMin} >= 0)
        AND (${table.rateMax} IS NULL OR ${table.rateMax} >= 0)
        AND (${table.rateMin} IS NULL OR ${table.rateMax} IS NULL OR ${table.rateMax} >= ${table.rateMin})`,
    ),
    check(
      "roles_published_at_matches",
      sql`${table.isPublished} = (${table.publishedAt} IS NOT NULL)`,
    ),
    check(
      "roles_board_removal",
      sql`(${table.boardRemovedAt} IS NULL) = (${table.boardRemovalReason} IS NULL)
        AND NOT (${table.isPublished} AND ${table.boardRemovedAt} IS NOT NULL)`,
    ),
  ],
)

/**
 * One shortlist per role per booker, plus one general "Saved talent" list (`role_id` NULL).
 * NULLS NOT DISTINCT makes the general list unique too, so M5 can upsert on right-swipe.
 */
export const shortlists = pgTable(
  "shortlists",
  {
    id: primaryUuid(),
    bookerId: uuid("booker_id")
      .notNull()
      .references(() => bookerProfiles.userId, { onDelete: "cascade" }),
    // Cascade, not SET NULL: a nulled role_id would collide with the general list and block the delete.
    roleId: uuid("role_id").references(() => roles.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (table) => [
    unique("shortlists_booker_role_key").on(table.bookerId, table.roleId).nullsNotDistinct(),
    index("shortlists_role_id_idx").on(table.roleId),
    check("shortlists_name_not_blank", sql`btrim(${table.name}) <> ''`),
  ],
)

export const shortlistEntries = pgTable(
  "shortlist_entries",
  {
    shortlistId: uuid("shortlist_id")
      .notNull()
      .references(() => shortlists.id, { onDelete: "cascade" }),
    talentId: uuid("talent_id")
      .notNull()
      .references(() => talentProfiles.userId, { onDelete: "cascade" }),
    note: text("note"),
    /** Booker's manual order; NULL sorts after ranked entries, then by `added_at`. */
    rank: integer("rank"),
    addedAt: timestamptz("added_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.shortlistId, table.talentId] }),
    index("shortlist_entries_talent_id_idx").on(table.talentId),
  ],
)
