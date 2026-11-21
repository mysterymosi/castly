CREATE TYPE "public"."verification_provider" AS ENUM('supabase_phone_otp', 'smile_id', 'cac', 'work_email', 'production_history');--> statement-breakpoint
CREATE TYPE "public"."verification_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"user_id" uuid NOT NULL,
	"tier" "verification_tier" NOT NULL,
	"provider" "verification_provider",
	"provider_ref" text,
	"status" "verification_status" DEFAULT 'pending' NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "verifications_provider_matches_tier" CHECK (
      case
        when "verifications"."provider" is null then "verifications"."tier" = 'professional' and "verifications"."status" = 'pending'
        when "verifications"."tier" = 'phone' then "verifications"."provider" = 'supabase_phone_otp'
        when "verifications"."tier" = 'id' then "verifications"."provider" = 'smile_id'
        else "verifications"."provider" in ('cac', 'work_email', 'production_history')
      end
    ),
	CONSTRAINT "verifications_opaque_provider_ref" CHECK (
      case
        when "verifications"."provider" is null then "verifications"."provider_ref" is null
        when "verifications"."provider" in ('work_email', 'production_history') then
          ("verifications"."provider_ref" is null or "verifications"."provider_ref" ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$')
        else "verifications"."provider_ref" is not null and "verifications"."provider_ref" ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$'
      end
    )
);
--> statement-breakpoint
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "verifications_user_tier_status_idx" ON "verifications" USING btree ("user_id","tier","status");--> statement-breakpoint
CREATE UNIQUE INDEX "verifications_user_provider_ref_uidx" ON "verifications" USING btree ("user_id","provider","provider_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "verifications_unassigned_request_uidx" ON "verifications" USING btree ("user_id") WHERE "verifications"."provider" is null;--> statement-breakpoint
ALTER TABLE "verifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
INSERT INTO "verifications" ("user_id", "tier", "provider", "provider_ref", "status", "reviewed_at", "created_at")
SELECT app_user.id, 'phone', 'supabase_phone_otp', app_user.id::text, 'approved',
       auth_user.phone_confirmed_at, auth_user.phone_confirmed_at
FROM public.users AS app_user
JOIN auth.users AS auth_user ON auth_user.id = app_user.id
WHERE auth_user.phone_confirmed_at IS NOT NULL AND btrim(auth_user.phone) <> '';--> statement-breakpoint
INSERT INTO "verifications" ("user_id", "tier", "status", "created_at")
SELECT user_id, 'professional', 'pending', verification_requested_at
FROM public.booker_profiles
WHERE verification_requested_at IS NOT NULL;
