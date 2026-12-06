import { sql } from "drizzle-orm"
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core"

import { primaryUuid, timestamptz } from "./columns.js"
import { users } from "./identity.js"

/**
 * One user blocking another (TECH_SPEC §5.8). A block hides each side from the other in both
 * directions; the deck applies it in stage 1 from M5, the block action itself ships in M7.
 */
export const blocks = pgTable(
  "blocks",
  {
    blockerId: uuid("blocker_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blockedId: uuid("blocked_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.blockerId, table.blockedId] }),
    // The reverse direction ("who blocked me"); the primary key covers the forward one.
    index("blocks_blocked_id_idx").on(table.blockedId),
    check("blocks_not_self", sql`${table.blockerId} <> ${table.blockedId}`),
  ],
)

export const sensitiveFilterAudit = pgTable(
  "sensitive_filter_audit",
  {
    id: primaryUuid(),
    // No foreign keys on booker or role: the audit trail must outlive a deleted profile or role.
    bookerId: uuid("booker_id").notNull(),
    roleId: uuid("role_id").notNull(),
    attributes: jsonb("attributes").$type<Record<string, unknown>>().notNull(),
    resultCount: integer("result_count").notNull(),
    /** True when `result_count` is a floor: a live count that stopped at its cap ("1,000+"). */
    resultCountIsLowerBound: boolean("result_count_is_lower_bound").notNull().default(false),
    source: text("source").$type<"search.query" | "search.count" | "deck.start" | "deck.refill" | "admin.deck.run">().notNull(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("sensitive_filter_audit_booker_created_idx").on(table.bookerId, table.createdAt.desc()),
    index("sensitive_filter_audit_role_created_idx").on(table.roleId, table.createdAt.desc()),
    check("sensitive_filter_audit_result_count_nonnegative", sql`${table.resultCount} >= 0`),
  ],
)
