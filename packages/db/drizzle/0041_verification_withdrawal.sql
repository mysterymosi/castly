CREATE TYPE "public"."verification_withdrawal_reason" AS ENUM('evidence_not_theirs', 'no_longer_valid', 'misconduct');--> statement-breakpoint
ALTER TABLE "verifications" ADD COLUMN "withdrawn_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "verifications" ADD COLUMN "withdrawn_by" uuid;--> statement-breakpoint
ALTER TABLE "verifications" ADD COLUMN "withdrawal_reason" "verification_withdrawal_reason";--> statement-breakpoint
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_withdrawn_by_users_id_fk" FOREIGN KEY ("withdrawn_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_withdrawal_complete" CHECK (("verifications"."withdrawn_at" is null) = ("verifications"."withdrawal_reason" is null)
        and ("verifications"."withdrawn_at" is null or ("verifications"."tier" = 'professional' and "verifications"."status" = 'approved')));