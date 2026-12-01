ALTER TABLE "note" ADD COLUMN "meta_pending" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "note" ADD COLUMN "meta_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "note" ADD COLUMN "meta_retry_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "note_meta_pending_idx" ON "note" USING btree ("meta_retry_at") WHERE "note"."meta_pending";