import { formatINR, type Paise } from "./money";
import { formatDateIST } from "./time";
import type { ReminderStage } from "./reminders";

/**
 * WhatsApp message bodies. In production these map to Meta-approved templates; here they are
 * plain text written to the outbox by the simulated adapter.
 */
export type TemplateId =
  | "trial_pass"
  | "welcome"
  | "renewal_T-7"
  | "renewal_T-3"
  | "renewal_T-0"
  | "renewal_T+3"
  | "renewal_T+10"
  | "dues"
  | "payment_receipt"
  | "missed_you"
  | "pt_booked"
  | "trial_followup";

export const TEMPLATE_CATEGORY: Record<TemplateId, "utility" | "marketing"> = {
  trial_pass: "utility",
  welcome: "utility",
  "renewal_T-7": "utility",
  "renewal_T-3": "utility",
  "renewal_T-0": "utility",
  "renewal_T+3": "utility",
  "renewal_T+10": "marketing",
  dues: "utility",
  payment_receipt: "utility",
  missed_you: "marketing",
  pt_booked: "utility",
  trial_followup: "marketing",
};

/**
 * What people read for a stored outbox status. The adapter is simulated, so a row stored as "sent"
 * was written here and never left the app.
 */
export const OUTBOX_STATUS_TEXT = {
  sent: "Prepared (demo, not sent)",
  skipped_no_consent: "Skipped: no consent",
} as const;

const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;

export function trialPassText(p: { name: string; gym: string; code: string; validUntil: number }): string {
  return `Hi ${first(p.name)}, your free trial pass at ${p.gym} is ready. Pass code ${p.code}, valid till ${formatDateIST(p.validUntil - 1)}. Show this at the desk. Reply STOP to opt out.`;
}

export function welcomeText(p: { name: string; gym: string; plan: string; endAt: number; link: string }): string {
  return `Welcome to ${p.gym}, ${first(p.name)}! Your ${p.plan} membership runs till ${formatDateIST(p.endAt)}. Open your page once on this phone, then scan the entrance QR to check in with one tap: ${p.link}`;
}

/**
 * What staff send with a member's own page link. A person who came in with an import has never seen our
 * notice, so their first message says what the gym keeps and where to say no.
 */
export function pageLinkText(p: { name: string; gym: string; link: string; needsNotice: boolean }): string {
  const notice = p.needsNotice ? ` ${p.gym} keeps your name, mobile number and membership dates to run your membership. On your page you choose which WhatsApp messages you get, or say no to all of them.` : "";
  return `Hi ${first(p.name)}, this is your ${p.gym} page: ${p.link} Open it once on this phone and the entrance QR will check you in with one tap.${notice}`;
}

/** `amount` is null when the member's plan is no longer sold; the text then names no price. */
export function renewalText(p: { stage: ReminderStage; name: string; gym: string; plan: string; endAt: number; amount: Paise | null; link: string }): string {
  const n = first(p.name);
  const date = formatDateIST(p.endAt);
  const price = p.amount === null ? "" : ` for ${formatINR(p.amount)}`;
  switch (p.stage) {
    case "T-7":
      return `Hi ${n}, your ${p.plan} at ${p.gym} ends on ${date}. Renew${price} in one tap: ${p.link}`;
    case "T-3":
      return `Hi ${n}, 3 days left on your ${p.gym} membership (ends ${date}). Renew now so your streak continues: ${p.link}`;
    case "T-0":
      return `Hi ${n}, your ${p.gym} membership ends today. Renew${price}: ${p.link}`;
    case "T+3":
      return `Hi ${n}, your ${p.gym} membership ended on ${date}. We have kept your spot. Renew here: ${p.link}`;
    case "T+10":
      return `Hi ${n}, we miss you at ${p.gym}! Come back this week and ${p.amount === null ? "pick a plan" : `restart with ${p.plan}`}: ${p.link}. Reply STOP to opt out of offers.`;
  }
}

export function duesText(p: { name: string; gym: string; amount: Paise; link: string }): string {
  return `Hi ${first(p.name)}, a balance of ${formatINR(p.amount)} is pending on your ${p.gym} membership. Pay by UPI here: ${p.link}`;
}

/** One message per payment, with every number it was recorded under. `endAt` is null once the membership has ended. */
export function receiptText(p: { name: string; gym: string; amount: Paise; invoiceNos: readonly string[]; endAt: number | null }): string {
  const valid = p.endAt === null ? "" : ` Membership valid till ${formatDateIST(p.endAt)}.`;
  return `Thanks ${first(p.name)}! ${formatINR(p.amount)} received by ${p.gym}. ${invoiceLabel(p.invoiceNos)}.${valid}`;
}

/** "Invoice RV-2026-000001", or "Invoices ..., ..." when one payment was recorded under several numbers. */
export function invoiceLabel(invoiceNos: readonly string[]): string {
  return `Invoice${invoiceNos.length > 1 ? "s" : ""} ${invoiceNos.join(", ")}`;
}

export function missedYouText(p: { name: string; gym: string; link: string }): string {
  return `Hi ${first(p.name)}, we missed you at ${p.gym} this week! Your trainer has kept a slot for you. Book or check your plan: ${p.link}. Reply STOP to opt out.`;
}

export function ptBookedText(p: { name: string; trainer: string; when: string; gym: string }): string {
  return `Hi ${first(p.name)}, your PT session with ${p.trainer} at ${p.gym} is booked for ${p.when}.`;
}

export function trialFollowupText(p: { name: string; gym: string; plan: string; amount: Paise; link: string }): string {
  return `Hi ${first(p.name)}, hope you enjoyed your trial at ${p.gym}! Join with ${p.plan} for ${formatINR(p.amount)} this week: ${p.link}. Reply STOP to opt out.`;
}
