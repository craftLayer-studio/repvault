import { describe, expect, it } from "vitest";
import { OUTBOX_STATUS_TEXT, receiptText, renewalText, TEMPLATE_CATEGORY, trialPassText, welcomeText } from "./messages";
import { REMINDER_RULES } from "./reminders";

const endAt = Date.UTC(2026, 11, 1, 18, 30);

describe("message templates", () => {
  it("uses the first name and formats rupees", () => {
    const t = renewalText({ stage: "T-7", name: "Neha Kulkarni", gym: "Demo Gym", plan: "Monthly", endAt, amount: 199900, link: "https://x/m/abc" });
    expect(t).toContain("Hi Neha,");
    expect(t).toContain("₹1,999");
    expect(t).toContain("https://x/m/abc");
  });
  it("marks win-back as marketing and includes an opt-out", () => {
    expect(TEMPLATE_CATEGORY["renewal_T+10"]).toBe("marketing");
    const t = renewalText({ stage: "T+10", name: "Rahul", gym: "G", plan: "Monthly", endAt, amount: 1, link: "l" });
    expect(t).toMatch(/STOP/);
  });
  it("names no price at any stage when the plan is no longer sold", () => {
    for (const { stage } of REMINDER_RULES) {
      const t = renewalText({ stage, name: "Neha", gym: "G", plan: "Old plan", endAt, amount: null, link: "https://x/m/abc" });
      expect(t).not.toMatch(/₹|null|NaN/);
      expect(t).toContain("https://x/m/abc");
    }
    expect(renewalText({ stage: "T+10", name: "Neha", gym: "G", plan: "Old plan", endAt, amount: null, link: "l" })).not.toContain("Old plan");
  });
  it("lists every receipt number, and a date only while the membership runs", () => {
    const one = receiptText({ name: "Neha", gym: "G", amount: 50000, invoiceNos: ["RV-2026-000001"], endAt });
    expect(one).toContain("Invoice RV-2026-000001.");
    expect(one).toContain("valid till");
    const two = receiptText({ name: "Neha", gym: "G", amount: 120000, invoiceNos: ["RV-2026-000001", "RV-2026-000002"], endAt: null });
    expect(two).toContain("Invoices RV-2026-000001, RV-2026-000002.");
    expect(two).not.toContain("valid till");
  });
  it("gives a new member the link that sets up one-tap check-in", () => {
    expect(welcomeText({ name: "Neha", gym: "G", plan: "Monthly", endAt, link: "https://x/m/abc" })).toContain("https://x/m/abc");
  });
  it("never tells a reader that a stored message was sent", () => {
    expect(OUTBOX_STATUS_TEXT.sent).toMatch(/not sent/);
  });
  it("builds a trial pass", () => {
    expect(trialPassText({ name: "Rahul Verma", gym: "G", code: "TRY-1234", validUntil: endAt })).toContain("TRY-1234");
  });
});
