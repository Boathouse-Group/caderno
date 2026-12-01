CREATE TABLE "render_timeout" (
	"key" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "render_timeout_expires_idx" ON "render_timeout" USING btree ("expires_at");