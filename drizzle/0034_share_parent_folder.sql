-- The place of an accepted share in the recipient's notebook (decision 0164): a nullable column
-- with no default and no backfill, a foreign key that clears it when that folder goes, and an
-- index for that lookup. Null, for every row, is the place each share has now. The previous
-- release reads no value of it and writes none. The foreign key holds writes to "folder" and the
-- index reads "share", one row per share, so a lock wait of at most 1 s bounds how long the
-- queries of both tables queue behind this migration.
SET LOCAL lock_timeout = '1s';--> statement-breakpoint
ALTER TABLE "share" ADD COLUMN "parent_folder_id" uuid;--> statement-breakpoint
ALTER TABLE "share" ADD CONSTRAINT "share_parent_folder_id_folder_id_fk" FOREIGN KEY ("parent_folder_id") REFERENCES "public"."folder"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "share_parent_folder_idx" ON "share" USING btree ("parent_folder_id");--> statement-breakpoint
SET LOCAL lock_timeout TO DEFAULT;
