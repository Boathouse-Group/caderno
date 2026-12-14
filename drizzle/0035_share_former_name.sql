-- A share follows the name its owner gives the folder (decision 0165): a table of the names it had
-- before, the name in the fingerprint of its accepted skills, and a mark for a name it does not
-- follow yet. No backfill: the table starts empty, null is the name the share has now, and the
-- mark has a constant default, which rewrites no row. The previous release reads and writes none
-- of them, and its inserts take the defaults. The foreign key and the columns lock "share", one row
-- per share, so a lock wait of at most 1 s bounds how long its queries queue behind this migration.
SET LOCAL lock_timeout = '1s';--> statement-breakpoint
CREATE TABLE "share_former_name" (
	"share_id" uuid NOT NULL,
	"name" text NOT NULL,
	"replaced_at" timestamp with time zone NOT NULL,
	CONSTRAINT "share_former_name_share_id_name_pk" PRIMARY KEY("share_id","name")
);
--> statement-breakpoint
ALTER TABLE "share" ADD COLUMN "skills_mount_name" text;--> statement-breakpoint
ALTER TABLE "share" ADD COLUMN "rename_pending" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "share_former_name" ADD CONSTRAINT "share_former_name_share_id_share_id_fk" FOREIGN KEY ("share_id") REFERENCES "public"."share"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
SET LOCAL lock_timeout TO DEFAULT;
