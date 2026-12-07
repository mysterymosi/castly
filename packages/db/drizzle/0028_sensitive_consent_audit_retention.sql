ALTER TABLE "sensitive_filter_audit" DROP CONSTRAINT "sensitive_filter_audit_booker_id_booker_profiles_user_id_fk";
--> statement-breakpoint
-- Sensitive values saved before 8.4 were entered under "never used to rank you", and the column
-- defaulted to true. Matching on them is opt-in, so withdraw that implied consent; talents turn it
-- on per value in Studio.
UPDATE "talent_attributes" a
SET "is_visible" = false
FROM "attribute_definitions" d
WHERE d.id = a.definition_id
  AND d.tier = 'sensitive'
  AND a.is_visible;
