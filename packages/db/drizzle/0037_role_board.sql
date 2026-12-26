CREATE TYPE "public"."board_removal_reason" AS ENUM('fee_solicitation', 'policy_breach');--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN "city_id" uuid;--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN "board_removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN "board_removed_by" uuid;--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN "board_removal_reason" "board_removal_reason";--> statement-breakpoint
ALTER TABLE "roles" ADD CONSTRAINT "roles_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roles" ADD CONSTRAINT "roles_board_removed_by_users_id_fk" FOREIGN KEY ("board_removed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "roles_city_id_idx" ON "roles" USING btree ("city_id");--> statement-breakpoint
CREATE INDEX "roles_board_idx" ON "roles" USING btree ("published_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "roles"."is_published";--> statement-breakpoint
ALTER TABLE "roles" ADD CONSTRAINT "roles_board_removal" CHECK (("roles"."board_removed_at" IS NULL) = ("roles"."board_removal_reason" IS NULL)
        AND NOT ("roles"."is_published" AND "roles"."board_removed_at" IS NOT NULL));