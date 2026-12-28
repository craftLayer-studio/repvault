CREATE TABLE "audit_log" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"staff_id" text,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_counters" (
	"org_id" text NOT NULL,
	"kind" text NOT NULL,
	"fin_year" text NOT NULL,
	"last_no" integer NOT NULL,
	CONSTRAINT "document_counters_org_id_kind_fin_year_pk" PRIMARY KEY("org_id","kind","fin_year")
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"kind" text NOT NULL,
	"number" text NOT NULL,
	"fin_year" text NOT NULL,
	"customer_id" text NOT NULL,
	"membership_id" text,
	"payment_id" text,
	"taxable_paise" integer,
	"cgst_paise" integer,
	"sgst_paise" integer,
	"total_paise" integer NOT NULL,
	"service_code" text,
	"snapshot" jsonb NOT NULL,
	"public_token" text NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "documents_public_token_unique" UNIQUE("public_token")
);
--> statement-breakpoint
CREATE TABLE "payment_allocations" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"payment_id" text NOT NULL,
	"membership_id" text NOT NULL,
	"amount_paise" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "admission_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "discount_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "discount_reason" text;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "bonus_months" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "bonus_days" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "due_on" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "gst_bp" integer;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "taxable_paise" integer;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "written_off_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "sold_by" text;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "desk_discount_bp" integer DEFAULT 1000 NOT NULL;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "service_code" text DEFAULT '999723' NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "admission_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_counters" ADD CONSTRAINT "document_counters_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_org_created" ON "audit_log" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_entity" ON "audit_log" USING btree ("org_id","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "documents_org_number" ON "documents" USING btree ("org_id","number");--> statement-breakpoint
CREATE INDEX "documents_customer" ON "documents" USING btree ("org_id","customer_id");--> statement-breakpoint
CREATE INDEX "documents_payment" ON "documents" USING btree ("org_id","payment_id");--> statement-breakpoint
CREATE INDEX "allocations_payment" ON "payment_allocations" USING btree ("org_id","payment_id");--> statement-breakpoint
CREATE INDEX "allocations_membership" ON "payment_allocations" USING btree ("org_id","membership_id");