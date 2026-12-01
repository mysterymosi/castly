CREATE TYPE "public"."verification_review_reason" AS ENUM('name_mismatch', 'insufficient_evidence');--> statement-breakpoint
DROP INDEX "verifications_user_provider_ref_uidx";--> statement-breakpoint
ALTER TABLE "verifications" ADD COLUMN "submitted_name" text;--> statement-breakpoint
ALTER TABLE "verifications" ADD COLUMN "review_reason" "verification_review_reason";--> statement-breakpoint
ALTER TABLE "verifications" ADD COLUMN "manual_review" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "verifications_professional_queue_idx" ON "verifications" USING btree ("created_at","id") WHERE "verifications"."tier" = 'professional' and "verifications"."status" = 'pending' and "verifications"."provider" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "verifications_user_provider_ref_uidx" ON "verifications" USING btree ("user_id","provider","provider_ref") WHERE "verifications"."tier" <> 'professional' or "verifications"."status" = 'pending';--> statement-breakpoint
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_review_reason_matches_status" CHECK ("verifications"."review_reason" is null or ("verifications"."tier" = 'professional' and "verifications"."status" = 'rejected'));