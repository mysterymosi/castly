CREATE TABLE "sensitive_filter_audit" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"booker_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"attributes" jsonb NOT NULL,
	"result_count" integer NOT NULL,
	"source" text NOT NULL,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sensitive_filter_audit_result_count_nonnegative" CHECK ("sensitive_filter_audit"."result_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "deck_queue" ADD COLUMN "sensitive_matches" text[] DEFAULT ARRAY[]::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "sensitive_filter_audit" ADD CONSTRAINT "sensitive_filter_audit_booker_id_booker_profiles_user_id_fk" FOREIGN KEY ("booker_id") REFERENCES "public"."booker_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sensitive_filter_audit" ADD CONSTRAINT "sensitive_filter_audit_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sensitive_filter_audit_booker_created_idx" ON "sensitive_filter_audit" USING btree ("booker_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "sensitive_filter_audit_role_created_idx" ON "sensitive_filter_audit" USING btree ("role_id","created_at" DESC NULLS LAST);--> statement-breakpoint
-- Default-deny. Only the API role can read or write the audit rows.
ALTER TABLE "sensitive_filter_audit" ENABLE ROW LEVEL SECURITY;
