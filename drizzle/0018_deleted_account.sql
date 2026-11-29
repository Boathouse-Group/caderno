CREATE TABLE "deleted_account" (
	"id_hash" text PRIMARY KEY NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "deleted_account_deleted_at_idx" ON "deleted_account" USING btree ("deleted_at");