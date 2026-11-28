CREATE TABLE "admin" (
	"user_id" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"added_by" text,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admin_action" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" text,
	"action" text NOT NULL,
	"target_user_id" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_failure" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" text NOT NULL,
	"smtp_code" integer,
	"error_class" text
);
--> statement-breakpoint
CREATE TABLE "operation_run" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"finished_at" timestamp with time zone DEFAULT now() NOT NULL,
	"bytes" bigint
);
--> statement-breakpoint
CREATE TABLE "user_suspension" (
	"user_id" text PRIMARY KEY NOT NULL,
	"suspended_by" text,
	"suspended_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "instance" ADD COLUMN "signups" text;--> statement-breakpoint
ALTER TABLE "instance" ADD COLUMN "signup_allow" text;--> statement-breakpoint
ALTER TABLE "user_plan" ADD COLUMN "plan_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_plan" ADD COLUMN "plan_set_by" text;--> statement-breakpoint
ALTER TABLE "admin" ADD CONSTRAINT "admin_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin" ADD CONSTRAINT "admin_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_action" ADD CONSTRAINT "admin_action_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_suspension" ADD CONSTRAINT "user_suspension_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_suspension" ADD CONSTRAINT "user_suspension_suspended_by_user_id_fk" FOREIGN KEY ("suspended_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_action_at_idx" ON "admin_action" USING btree ("at");--> statement-breakpoint
CREATE INDEX "email_failure_at_idx" ON "email_failure" USING btree ("at");--> statement-breakpoint
CREATE INDEX "operation_run_kind_idx" ON "operation_run" USING btree ("kind","finished_at");--> statement-breakpoint
ALTER TABLE "user_plan" ADD CONSTRAINT "user_plan_plan_set_by_user_id_fk" FOREIGN KEY ("plan_set_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance" ADD CONSTRAINT "instance_signups" CHECK ("instance"."signups" in ('open', 'invite-only'));--> statement-breakpoint
-- The setup wizard's admin stays an admin.
INSERT INTO "admin" ("user_id", "source", "added_at")
SELECT "admin_user_id", 'setup', coalesce("setup_completed_at", now()) FROM "instance"
WHERE "admin_user_id" IS NOT NULL
ON CONFLICT DO NOTHING;