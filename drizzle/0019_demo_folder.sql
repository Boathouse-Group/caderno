ALTER TABLE "note" ADD COLUMN "is_demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_milestone" ADD COLUMN "demo_created_at" timestamp with time zone;