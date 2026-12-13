CREATE TYPE "public"."folder_change_kind" AS ENUM('created', 'renamed', 'moved', 'deleted');--> statement-breakpoint
CREATE TABLE "folder_change" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"actor_id" text,
	"connection_id" uuid,
	"kind" "folder_change_kind" NOT NULL,
	"path" text NOT NULL,
	"previous_path" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "folder_change" ADD CONSTRAINT "folder_change_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "folder_change" ADD CONSTRAINT "folder_change_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "folder_change" ADD CONSTRAINT "folder_change_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "folder_change_owner_idx" ON "folder_change" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "folder_change_connection_idx" ON "folder_change" USING btree ("connection_id","created_at");