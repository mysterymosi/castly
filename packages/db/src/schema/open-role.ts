import { index, pgTable, primaryKey, uuid } from "drizzle-orm/pg-core"

import { roles } from "./booker.js"
import { timestamptz } from "./columns.js"
import { talentProfiles } from "./talent.js"

/**
 * A talent's one-tap "I'm interested" on a published role (PRD §7.4). It only lifts them in that
 * role's deck: no message, no application. The weekly cap is enforced by `openRole.raiseHand`.
 */
export const raisedHands = pgTable(
  "raised_hands",
  {
    talentId: uuid("talent_id")
      .notNull()
      .references(() => talentProfiles.userId, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.talentId, table.roleId] }),
    // Counting a talent's last seven days.
    index("raised_hands_talent_created_idx").on(table.talentId, table.createdAt.desc()),
    index("raised_hands_role_id_idx").on(table.roleId),
  ],
)
