import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import type { DocumentSnapshot, ImportCells } from "@/domain";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().default(sql`now()`);

/** A gym or studio (tenant). Every other business row carries org_id. */
export const orgs = pgTable("orgs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  address: text("address").notNull().default(""),
  gstin: text("gstin"),
  /** The owner's answer to "GST registered?". Null: not asked yet, so a saved GSTIN decides. */
  gstRegistered: boolean("gst_registered"),
  /** Up to 4 capital letters in front of receipt numbers. Null: not chosen. */
  receiptPrefix: text("receipt_prefix"),
  upiVpa: text("upi_vpa").notNull(),
  whatsapp: text("whatsapp").notNull(),
  /** Unguessable token in the entrance (check-in) QR. */
  checkinToken: text("checkin_token").notNull().unique(),
  /** Unguessable token in the walk-in (trial) QR. */
  trialToken: text("trial_token").notNull().unique(),
  isDemo: boolean("is_demo").notNull().default(false),
  /** Counter of the old invoice numbers. New papers are numbered in `document_counters`. */
  invoiceSeq: integer("invoice_seq").notNull().default(0),
  /** Most that desk staff may take off a plan, in basis points of its price. More needs the owner. */
  deskDiscountBp: integer("desk_discount_bp").notNull().default(1000),
  /** Service code (SAC) printed on tax invoices. */
  serviceCode: text("service_code").notNull().default("999723"),
  createdAt: createdAt(),
});

export const staff = pgTable(
  "staff",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    role: text("role", { enum: ["owner", "desk", "trainer"] }).notNull(),
    /** Trainer PT commission in basis points (4000 = 40%). */
    commissionBp: integer("commission_bp").notNull().default(0),
    /** Price of one PT session with this trainer, paise. */
    ptRatePaise: integer("pt_rate_paise").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("staff_org_phone").on(t.orgId, t.phone), index("staff_phone").on(t.phone)],
);

/** Members and walk-in leads (the CRM), keyed per org by E.164 phone and `familyNo`: a family can share one phone. */
export const customers = pgTable(
  "customers",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id),
    phone: text("phone").notNull(),
    /** 0 for the first person on this phone, then 1, 2, ... for others in the family. */
    familyNo: integer("family_no").notNull().default(0),
    name: text("name").notNull(),
    kind: text("kind", { enum: ["lead", "member"] }).notNull(),
    leadStage: text("lead_stage", { enum: ["new", "contacted", "visited", "converted", "lost"] }),
    source: text("source", { enum: ["trial_qr", "desk", "import", "referral"] }).notNull(),
    goal: text("goal"),
    /** Unguessable token for the member's personal page (/m/<token>) used in WhatsApp links. */
    accessToken: text("access_token").notNull().unique(),
    memberSince: ts("member_since"),
    /** Set for people who came in with an import. They gave no consent here, so they have no consent record. */
    importedAt: ts("imported_at"),
    memberCode: text("member_code"),
    /** The batch as written in the imported list. */
    batchLabel: text("batch_label"),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("customers_org_phone_family").on(t.orgId, t.phone, t.familyNo), index("customers_org_kind").on(t.orgId, t.kind)],
);

export const consentRecords = pgTable(
  "consent_records",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id),
    customerId: text("customer_id").notNull().references(() => customers.id),
    purpose: text("purpose", { enum: ["service", "marketing"] }).notNull(),
    granted: boolean("granted").notNull(),
    noticeVersion: text("notice_version").notNull(),
    channel: text("channel", { enum: ["qr_web", "member_page", "desk"] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("consent_customer").on(t.orgId, t.customerId)],
);

export const plans = pgTable("plans", {
  id: text("id").primaryKey(),
  orgId: text("org_id").notNull().references(() => orgs.id),
  name: text("name").notNull(),
  /** Length in days; for a plan in months an average, used only to sort. */
  durationDays: integer("duration_days").notNull(),
  /** Length in calendar months. Null for a plan counted in days. */
  durationMonths: integer("duration_months"),
  /** Price before GST, paise. */
  pricePaise: integer("price_paise").notNull(),
  /** What the member pays, GST inside, paise. Null on plans saved before this column: GST is then added to `pricePaise`. */
  finalPricePaise: integer("final_price_paise"),
  /** GST in basis points (500 = 5%). */
  gstBp: integer("gst_bp").notNull(),
  /** Joining fee, charged once per person with their first plan, paise. */
  admissionPaise: integer("admission_paise").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const memberships = pgTable(
  "memberships",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id),
    customerId: text("customer_id").notNull().references(() => customers.id),
    planId: text("plan_id").notNull().references(() => plans.id),
    planName: text("plan_name").notNull(),
    startAt: ts("start_at").notNull(),
    /** IST midnight of the last valid day (inclusive). */
    endAt: ts("end_at").notNull(),
    frozenFrom: ts("frozen_from"),
    frozenUntil: ts("frozen_until"),
    /** Total including GST, paise. */
    totalPaise: integer("total_paise").notNull(),
    paidPaise: integer("paid_paise").notNull().default(0),
    /** Brought in by an import: total and paid are opening balances, with no payment or receipt behind them. */
    isOpening: boolean("is_opening").notNull().default(false),
    /** Joining fee inside the total. */
    admissionPaise: integer("admission_paise").notNull().default(0),
    /** Taken off the plan price; the total is already lower by this much. */
    discountPaise: integer("discount_paise").notNull().default(0),
    discountReason: text("discount_reason"),
    /** Free time inside the dates, kept apart from the paid time. */
    bonusMonths: integer("bonus_months").notNull().default(0),
    bonusDays: integer("bonus_days").notNull().default(0),
    /** Day the rest is due. Null when paid in full, and on rows from before due dates: read those with `billDueDay`. */
    dueOn: ts("due_on"),
    /** GST rate and value before GST as sold. Null on rows from before this column. */
    gstBp: integer("gst_bp"),
    taxablePaise: integer("taxable_paise"),
    /** Dues the owner gave up. */
    writtenOffPaise: integer("written_off_paise").notNull().default(0),
    soldBy: text("sold_by"),
    createdAt: createdAt(),
  },
  (t) => [index("memberships_org_end").on(t.orgId, t.endAt), index("memberships_customer").on(t.orgId, t.customerId)],
);

export const payments = pgTable(
  "payments",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id),
    customerId: text("customer_id").notNull().references(() => customers.id),
    /** The one membership it paid for. Null when it cleared several: see `payment_allocations`. */
    membershipId: text("membership_id").references(() => memberships.id),
    ptSessionId: text("pt_session_id"),
    amountPaise: integer("amount_paise").notNull(),
    mode: text("mode", { enum: ["upi", "cash", "card", "bank"] }).notNull(),
    /** Receipt number; before `documents` existed, an invoice number like RV-2026-000001. */
    invoiceNo: text("invoice_no").notNull(),
    paidAt: ts("paid_at").notNull(),
    recordedBy: text("recorded_by"),
    /** A wrong payment is cancelled, never deleted: its number stays and the money is due again. */
    status: text("status", { enum: ["ok", "cancelled"] }).notNull().default("ok"),
    cancelledBy: text("cancelled_by"),
    cancelledAt: ts("cancelled_at"),
    cancelReason: text("cancel_reason"),
    /** When staff found this UPI, card or bank payment in the bank app. Always null for cash. */
    matchedAt: ts("matched_at"),
  },
  (t) => [index("payments_org_paid").on(t.orgId, t.paidAt), uniqueIndex("payments_org_invoice").on(t.orgId, t.invoiceNo)],
);

/** What each payment was for. A payment from before this table has no rows here: its `membership_id` says it. */
export const paymentAllocations = pgTable(
  "payment_allocations",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id),
    paymentId: text("payment_id").notNull().references(() => payments.id),
    membershipId: text("membership_id").notNull().references(() => memberships.id),
    amountPaise: integer("amount_paise").notNull(),
  },
  (t) => [index("allocations_payment").on(t.orgId, t.paymentId), index("allocations_membership").on(t.orgId, t.membershipId)],
);

/** Money given back. The payment stays as it was, and so do the dues. */
export const refunds = pgTable(
  "refunds",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id),
    paymentId: text("payment_id").notNull().references(() => payments.id),
    amountPaise: integer("amount_paise").notNull(),
    mode: text("mode", { enum: ["upi", "cash", "card", "bank"] }).notNull(),
    /** Null once the person is erased. */
    reason: text("reason"),
    /** The owner who allowed it. */
    staffId: text("staff_id").notNull(),
    /** Whose cash drawer the money came from; the owner's own for other ways of paying. */
    paidBy: text("paid_by").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("refunds_org_created").on(t.orgId, t.createdAt), index("refunds_payment").on(t.orgId, t.paymentId)],
);

/** One person's cash count for one day. A reopened close stays as it was; closing again adds a new row. */
export const dayCloses = pgTable(
  "day_closes",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id),
    staffId: text("staff_id").notNull().references(() => staff.id),
    /** IST midnight of the day. */
    day: ts("day").notNull(),
    openingPaise: integer("opening_paise").notNull(),
    /** What should be in the drawer, worked out when the day was closed. */
    expectedPaise: integer("expected_paise").notNull(),
    countedPaise: integer("counted_paise").notNull(),
    handedOverPaise: integer("handed_over_paise").notNull(),
    note: text("note"),
    closedAt: ts("closed_at").notNull(),
    reopenedAt: ts("reopened_at"),
  },
  (t) => [uniqueIndex("day_closes_one_standing").on(t.orgId, t.staffId, t.day).where(sql`${t.reopenedAt} is null`), index("day_closes_org_day").on(t.orgId, t.day)],
);

/** Receipts, tax invoices and credit notes. A paper is never deleted, and only `cancelled_at` changes; `snapshot` holds what it said when it was made. */
export const documents = pgTable(
  "documents",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id),
    kind: text("kind", { enum: ["receipt", "tax_invoice", "credit_note"] }).notNull(),
    number: text("number").notNull(),
    /** April to March, for example 2627. */
    finYear: text("fin_year").notNull(),
    customerId: text("customer_id").notNull().references(() => customers.id),
    membershipId: text("membership_id").references(() => memberships.id),
    paymentId: text("payment_id").references(() => payments.id),
    /** Set on a credit note: the refund it was made for. */
    refundId: text("refund_id").references(() => refunds.id),
    /** The tax figures are filled on tax invoices and credit notes only. */
    taxablePaise: integer("taxable_paise"),
    cgstPaise: integer("cgst_paise"),
    sgstPaise: integer("sgst_paise"),
    totalPaise: integer("total_paise").notNull(),
    serviceCode: text("service_code"),
    snapshot: jsonb("snapshot").$type<DocumentSnapshot>().notNull(),
    /** Unguessable token of the public page (/r/<token>). */
    publicToken: text("public_token").notNull().unique(),
    issuedAt: ts("issued_at").notNull(),
    cancelledAt: ts("cancelled_at"),
  },
  (t) => [uniqueIndex("documents_org_number").on(t.orgId, t.number), index("documents_customer").on(t.orgId, t.customerId), index("documents_payment").on(t.orgId, t.paymentId)],
);

/** Last number used per gym, kind of paper and financial year. Raised in the same transaction as the paper, so no number is skipped. */
export const documentCounters = pgTable(
  "document_counters",
  {
    orgId: text("org_id").notNull().references(() => orgs.id),
    kind: text("kind", { enum: ["receipt", "tax_invoice", "credit_note"] }).notNull(),
    finYear: text("fin_year").notNull(),
    lastNo: integer("last_no").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.kind, t.finYear] })],
);

/** Who did what to money. Rows are only added, never changed, and hold ids and amounts but no names or phones. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id),
    staffId: text("staff_id"),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull(),
    before: jsonb("before").$type<Record<string, unknown>>(),
    after: jsonb("after").$type<Record<string, unknown>>(),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_org_created").on(t.orgId, t.createdAt), index("audit_entity").on(t.orgId, t.entityId)],
);

export const checkIns = pgTable(
  "check_ins",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id),
    customerId: text("customer_id").notNull().references(() => customers.id),
    at: ts("at").notNull(),
    method: text("method", { enum: ["self_qr", "desk", "trial"] }).notNull(),
  },
  (t) => [index("checkins_org_at").on(t.orgId, t.at), index("checkins_customer_at").on(t.orgId, t.customerId, t.at)],
);

export const trialPasses = pgTable("trial_passes", {
  id: text("id").primaryKey(),
  orgId: text("org_id").notNull().references(() => orgs.id),
  customerId: text("customer_id").notNull().references(() => customers.id),
  code: text("code").notNull(),
  validFrom: ts("valid_from").notNull(),
  validUntil: ts("valid_until").notNull(),
  usedAt: ts("used_at"),
  createdAt: createdAt(),
});

/** Simulated messaging adapter: every WhatsApp send lands here and is shown in the owner UI. */
export const outbox = pgTable(
  "outbox",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id),
    customerId: text("customer_id").references(() => customers.id),
    channel: text("channel", { enum: ["whatsapp", "sms", "email"] }).notNull(),
    toAddress: text("to_address").notNull(),
    template: text("template").notNull(),
    category: text("category", { enum: ["utility", "marketing"] }).notNull(),
    body: text("body").notNull(),
    status: text("status", { enum: ["sent", "skipped_no_consent"] }).notNull(),
    /** Prevents the same automated reminder going out twice. */
    dedupeKey: text("dedupe_key"),
    createdAt: createdAt(),
  },
  (t) => [index("outbox_org_created").on(t.orgId, t.createdAt), uniqueIndex("outbox_org_dedupe").on(t.orgId, t.dedupeKey)],
);

/** Outreach to at-risk members (who was contacted, how, outcome). */
export const riskActions = pgTable("risk_actions", {
  id: text("id").primaryKey(),
  orgId: text("org_id").notNull().references(() => orgs.id),
  customerId: text("customer_id").notNull().references(() => customers.id),
  action: text("action", { enum: ["whatsapp", "call", "dismissed"] }).notNull(),
  note: text("note"),
  staffId: text("staff_id"),
  createdAt: createdAt(),
});

export const ptSessions = pgTable(
  "pt_sessions",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id),
    trainerId: text("trainer_id").notNull().references(() => staff.id),
    customerId: text("customer_id").notNull().references(() => customers.id),
    startsAt: ts("starts_at").notNull(),
    pricePaise: integer("price_paise").notNull(),
    status: text("status", { enum: ["booked", "done", "cancelled", "no_show"] }).notNull(),
    bookedVia: text("booked_via", { enum: ["member_page", "desk"] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("pt_org_starts").on(t.orgId, t.startsAt)],
);

export const otpCodes = pgTable("otp_codes", {
  id: text("id").primaryKey(),
  phone: text("phone").notNull(),
  codeHash: text("code_hash").notNull(),
  expiresAt: ts("expires_at").notNull(),
  attempts: integer("attempts").notNull().default(0),
  usedAt: ts("used_at"),
  createdAt: createdAt(),
});

/** One saved member import. Undoing it marks the row; the row itself stays. */
export const importBatches = pgTable(
  "import_batches",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => orgs.id),
    staffId: text("staff_id").notNull(),
    fileName: text("file_name"),
    rowCount: integer("row_count").notNull(),
    okCount: integer("ok_count").notNull(),
    errorCount: integer("error_count").notNull(),
    status: text("status", { enum: ["done", "undone"] }).notNull().default("done"),
    /** When this staff member ticked "These members gave me this number for membership messages". Null: not ticked. */
    consentStatementAt: ts("consent_statement_at"),
    createdAt: createdAt(),
    undoneAt: ts("undone_at"),
  },
  (t) => [index("import_batches_org").on(t.orgId, t.createdAt)],
);

export const importRows = pgTable(
  "import_rows",
  {
    id: text("id").primaryKey(),
    batchId: text("batch_id").notNull().references(() => importBatches.id),
    orgId: text("org_id").notNull().references(() => orgs.id),
    rowNo: integer("row_no").notNull(),
    /** The cells of a row that needs fixing, so it can be downloaded. Cleared after 30 days; never kept for other rows. */
    raw: jsonb("raw").$type<ImportCells>(),
    status: text("status", { enum: ["imported", "fix", "already", "undone"] }).notNull(),
    error: text("error"),
    /** Who the row became. Null once undone. */
    customerId: text("customer_id"),
  },
  (t) => [index("import_rows_batch").on(t.orgId, t.batchId)],
);
