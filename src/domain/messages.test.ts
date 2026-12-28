import { describe, expect, it } from "vitest";
import { OUTBOX_STATUS_TEXT, pageLinkText, receiptText, renewalText, TEMPLATE_CATEGORY, trialPassText, welcomeText } from "./messages";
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
  it("links every paper by its own name, and gives a date only while the membership runs", () => {
    const receipt = (n: number) => ({ title: "Receipt", number: `IRON2627-00000${n}`, link: `https://x/r/${n}` });
    const one = receiptText({ name: "Neha", gym: "G", amount: 50000, papers: [receipt(1)], endAt });
    expect(one).toContain("Receipt IRON2627-000001: https://x/r/1");
    expect(one).toContain("valid till");
    expect(one).not.toMatch(/invoice/i);
    const two = receiptText({ name: "Neha", gym: "G", amount: 120000, papers: [receipt(1), receipt(2)], endAt: null });
    expect(two).toContain("https://x/r/1 Receipt IRON2627-000002: https://x/r/2");
    expect(two).not.toContain("valid till");
  });
  it("tells a new member what was received, only when something was", () => {
    const base = { name: "Neha", gym: "G", plan: "Monthly", endAt, link: "https://x/m/abc" };
    expect(welcomeText({ ...base, paid: { amount: 50000, papers: [{ title: "Receipt", number: "RV2627-000001", link: "https://x/r/1" }] } })).toContain("We received ₹500. Receipt RV2627-000001");
    expect(welcomeText(base)).not.toContain("₹");
  });
  it("puts the privacy notice only in the first message to someone who was imported", () => {
    const base = { name: "Neha Rao", gym: "G", link: "https://x/m/abc" };
    expect(pageLinkText({ ...base, needsNotice: true })).toMatch(/keeps your name, mobile number.*say no/);
    expect(pageLinkText({ ...base, needsNotice: false })).not.toMatch(/keeps your name/);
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
