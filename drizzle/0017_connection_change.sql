CREATE TABLE "connection_change" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"access" "connection_access",
	"all_folders" boolean,
	"folders_added" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"folders_removed" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "connection_change" ADD CONSTRAINT "connection_change_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connection_change_connection_idx" ON "connection_change" USING btree ("connection_id","created_at");