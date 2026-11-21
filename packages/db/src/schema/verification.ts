import { sql } from "drizzle-orm"
import {
  check,
  index,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { verificationTier } from "./booker.js"
import { primaryUuid, timestamptz } from "./columns.js"
import { users } from "./identity.js"

export const verificationProvider = pgEnum("verification_provider", [
  "supabase_phone_otp",
  "smile_id",
  "cac",
  "work_email",
  "production_history",
])
export const verificationStatus = pgEnum("verification_status", [
  "pending",
  "approved",
  "rejected",
])

/**
 * A verification records a reference and an outcome. Identity media stays at the provider.
 * Manual methods (`work_email`, `production_history`) have no external reference, so
 * `provider_ref` may stay null for them; every other provider must supply an opaque one.
 */
export const verifications = pgTable(
  "verifications",
  {
    id: primaryUuid(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tier: verificationTier("tier").notNull(),
    provider: verificationProvider("provider"),
    providerRef: text("provider_ref"),
    status: verificationStatus("status").notNull().default("pending"),
    reviewedBy: uuid("reviewed_by").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamptz("reviewed_at"),
    expiresAt: timestamptz("expires_at"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("verifications_user_tier_status_idx").on(
      table.userId,
      table.tier,
      table.status
    ),
    // Scoped per user: a provider reference such as a company registration number may
    // legitimately appear on several people's verifications.
    uniqueIndex("verifications_user_provider_ref_uidx").on(
      table.userId,
      table.provider,
      table.providerRef
    ),
    // The existing booker request records intent before a verification method is selected.
    uniqueIndex("verifications_unassigned_request_uidx")
      .on(table.userId)
      .where(sql`${table.provider} is null`),
    check(
      "verifications_provider_matches_tier",
      sql`
      case
        when ${table.provider} is null then ${table.tier} = 'professional' and ${table.status} = 'pending'
        when ${table.tier} = 'phone' then ${table.provider} = 'supabase_phone_otp'
        when ${table.tier} = 'id' then ${table.provider} = 'smile_id'
        else ${table.provider} in ('cac', 'work_email', 'production_history')
      end
    `
    ),
    check(
      "verifications_opaque_provider_ref",
      sql`
      case
        when ${table.provider} is null then ${table.providerRef} is null
        when ${table.provider} in ('work_email', 'production_history') then
          (${table.providerRef} is null or ${table.providerRef} ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$')
        else ${table.providerRef} is not null and ${table.providerRef} ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$'
      end
    `
    ),
  ]
)
