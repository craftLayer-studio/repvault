CREATE TABLE "import_batches" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"staff_id" text NOT NULL,
	"file_name" text,
	"row_count" integer NOT NULL,
	"ok_count" integer NOT NULL,
	"error_count" integer NOT NULL,
	"status" text DEFAULT 'done' NOT NULL,
	"consent_statement_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "import_rows" (
	"id" text PRIMARY KEY NOT NULL,
	"batch_id" text NOT NULL,
	"org_id" text NOT NULL,
	"row_no" integer NOT NULL,
	"raw" jsonb,
	"status" text NOT NULL,
	"error" text,
	"customer_id" text
);
--> statement-breakpoint
DROP INDEX "customers_org_phone";--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "family_no" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "imported_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "member_code" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "batch_label" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "is_opening" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "gst_registered" boolean;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "receipt_prefix" text;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "duration_months" integer;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "final_price_paise" integer;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_batch_id_import_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."import_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_batches_org" ON "import_batches" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE INDEX "import_rows_batch" ON "import_rows" USING btree ("org_id","batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customers_org_phone_family" ON "customers" USING btree ("org_id","phone","family_no");