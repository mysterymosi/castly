CREATE TABLE "raised_hands" (
	"talent_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "raised_hands_talent_id_role_id_pk" PRIMARY KEY("talent_id","role_id")
);
--> statement-breakpoint
ALTER TABLE "raised_hands" ADD CONSTRAINT "raised_hands_talent_id_talent_profiles_user_id_fk" FOREIGN KEY ("talent_id") REFERENCES "public"."talent_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raised_hands" ADD CONSTRAINT "raised_hands_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "raised_hands_talent_created_idx" ON "raised_hands" USING btree ("talent_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "raised_hands_role_id_idx" ON "raised_hands" USING btree ("role_id");--> statement-breakpoint
-- Default-deny (0000/0001): RLS on, no policies. Read and written through tRPC only.
ALTER TABLE "raised_hands" ENABLE ROW LEVEL SECURITY;
