-- Match the API's field name, record when sets change, and make names unique per booker
-- (ignoring case) so "Actors" can't be saved twice.
ALTER TABLE "saved_filters" DROP CONSTRAINT "saved_filters_filter_object";--> statement-breakpoint
DROP INDEX "saved_filters_booker_name_idx";--> statement-breakpoint
ALTER TABLE "saved_filters" RENAME COLUMN "filter" TO "filters";--> statement-breakpoint
ALTER TABLE "saved_filters" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_filters" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "saved_filters_booker_name_unique" ON "saved_filters" USING btree ("booker_id",lower("name"));--> statement-breakpoint
ALTER TABLE "saved_filters" ADD CONSTRAINT "saved_filters_filters_object" CHECK (jsonb_typeof("saved_filters"."filters") = 'object');
