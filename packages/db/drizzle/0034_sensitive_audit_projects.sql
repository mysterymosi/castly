ALTER TABLE "sensitive_filter_audit" ADD COLUMN "project_id" uuid;--> statement-breakpoint
CREATE INDEX "sensitive_filter_audit_created_idx" ON "sensitive_filter_audit" USING btree ("created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
UPDATE public.sensitive_filter_audit AS audit
SET project_id = role.project_id
FROM public.roles AS role
WHERE role.id = audit.role_id;
