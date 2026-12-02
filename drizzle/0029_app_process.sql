CREATE TABLE "app_process" (
	"id" uuid PRIMARY KEY NOT NULL,
	"secret_fingerprint" text NOT NULL,
	"host_name" text NOT NULL,
	"seen_at" timestamp with time zone NOT NULL
);
