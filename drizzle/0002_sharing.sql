CREATE TYPE "public"."share_access" AS ENUM('read', 'write');--> statement-breakpoint
CREATE TABLE "share" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"folder_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"grantee_email" text NOT NULL,
	"grantee_id" text,
	"access" "share_access" NOT NULL,
	"mount_name" text,
	"skills_accepted_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "share" ADD CONSTRAINT "share_folder_id_folder_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."folder"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share" ADD CONSTRAINT "share_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share" ADD CONSTRAINT "share_grantee_id_user_id_fk" FOREIGN KEY ("grantee_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "share_folder_email_idx" ON "share" USING btree ("folder_id","grantee_email");--> statement-breakpoint
CREATE UNIQUE INDEX "share_grantee_mount_idx" ON "share" USING btree ("grantee_id","mount_name") WHERE "share"."grantee_id" is not null;--> statement-breakpoint
CREATE INDEX "share_grantee_idx" ON "share" USING btree ("grantee_id");--> statement-breakpoint
CREATE INDEX "share_email_idx" ON "share" USING btree ("grantee_email");