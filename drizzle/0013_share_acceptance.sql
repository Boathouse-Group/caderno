CREATE TYPE "public"."share_status" AS ENUM('pending', 'accepted', 'declined');--> statement-breakpoint
CREATE TABLE "share_decline" (
	"folder_id" uuid NOT NULL,
	"grantee_email" text NOT NULL,
	"declined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "share_decline_folder_id_grantee_email_pk" PRIMARY KEY("folder_id","grantee_email")
);
--> statement-breakpoint
ALTER TABLE "share" ADD COLUMN "status" "share_status" DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "share" ADD COLUMN "responded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "share_decline" ADD CONSTRAINT "share_decline_folder_id_folder_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."folder"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Shares that already reached an account were immediate before decision 0049: they stay accepted.
-- Shares still waiting for a sign-up stay pending and wait for the recipient's answer.
UPDATE "share" SET "status" = 'accepted', "responded_at" = "created_at" WHERE "grantee_id" IS NOT NULL;