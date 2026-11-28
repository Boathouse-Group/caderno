CREATE TABLE "user_milestone" (
	"user_id" text PRIMARY KEY NOT NULL,
	"first_sign_in_at" timestamp with time zone,
	"first_call_at" timestamp with time zone,
	"first_agent_note_at" timestamp with time zone,
	"first_agent_note_path" text,
	"activated_at" timestamp with time zone,
	"habit_at" timestamp with time zone,
	"template_used" text
);
--> statement-breakpoint
ALTER TABLE "user_milestone" ADD CONSTRAINT "user_milestone_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;