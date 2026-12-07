CREATE TABLE "saved_filters" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"booker_id" uuid NOT NULL,
	"name" text NOT NULL,
	"filter" jsonb NOT NULL,
	CONSTRAINT "saved_filters_name_length" CHECK (char_length(btrim("saved_filters"."name")) between 1 and 80),
	CONSTRAINT "saved_filters_filter_object" CHECK (jsonb_typeof("saved_filters"."filter") = 'object')
);
--> statement-breakpoint
ALTER TABLE "saved_filters" ADD CONSTRAINT "saved_filters_booker_id_booker_profiles_user_id_fk" FOREIGN KEY ("booker_id") REFERENCES "public"."booker_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "saved_filters_booker_name_idx" ON "saved_filters" USING btree ("booker_id","name","id");--> statement-breakpoint
ALTER TABLE "saved_filters" ENABLE ROW LEVEL SECURITY;
