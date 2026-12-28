"use client";

import { HStack } from "@astryxdesign/core/Stack";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { formatDateIST, formatINR, PAYMENT_MODE_LABEL, sharePapersText, waMeLink, type PaperLink, type PaymentMode } from "@/domain";
import { post } from "@/lib/client";
import { PayPanel, ReasonPanel, RefundPanel, type DueLineView } from "./PayPanel";
import { SellPanel, type Desk } from "./SellPanel";
import type { useAction } from "./useAction";

/** A money action staff started from a list or from a member's page. */
export type MoneyTask =
  | { kind: "sell"; id: string; name: string; phone: string; prevEndAt: number | null }
  | { kind: "pay"; id: string; name: string; phone: string; lines: DueLineView[] }
  | { kind: "write_off"; name: string; line: DueLineView }
  | { kind: "undo_write_off"; name: string; membershipId: string; planName: string; amountPaise: number }
  | { kind: "cancel"; name: string; paymentId: string; number: string; amountPaise: number; mode: PaymentMode }
  | { kind: "refund"; name: string; phone: string; paymentId: string; number: string; maxPaise: number; holders: { id: string; name: string }[]; me: string };

/** Papers just made, with who they are for. */
export type FreshPapers = { name: string; phone: string; papers: PaperLink[] };

type Run = ReturnType<typeof useAction>["run"];

export function MoneyPanel({ task, desk, run, onDone, onCancel }: { task: MoneyTask; desk: Desk; run: Run; onDone: (fresh: FreshPapers | null) => void; onCancel: () => void }) {
  const finish = (r: { papers: PaperLink[] } | undefined, who: { name: string; phone: string }) => r && onDone({ name: who.name, phone: who.phone, papers: r.papers });
  switch (task.kind) {
    case "sell":
      return (
        <SellPanel
          key={task.id}
          title={`${task.prevEndAt === null ? "Sell a plan to" : "Renew"} ${task.name}`}
          who={task.name}
          prevEndAt={task.prevEndAt}
          desk={desk}
          onCancel={onCancel}
          onSubmit={async (sale) => finish(await run(() => post<{ papers: PaperLink[] }>("/api/staff/sell", { customerId: task.id, ...sale }), `Plan sold to ${task.name}`), task)}
        />
      );
    case "pay":
      return (
        <PayPanel
          key={task.id}
          name={task.name}
          lines={task.lines}
          onCancel={onCancel}
          onSubmit={async (p) => finish(await run(() => post<{ papers: PaperLink[]; duesPaise: number }>("/api/staff/payment", { customerId: task.id, ...p }), (r) => `${formatINR(p.amountPaise)} recorded for ${task.name}. ${r.duesPaise > 0 ? `${formatINR(r.duesPaise)} is still due.` : "Nothing is due now."}`), task)}
        />
      );
    case "write_off":
      return (
        <ReasonPanel
          key={task.line.membershipId}
          title={`Write off ${formatINR(task.line.duePaise)} from ${task.name}?`}
          text={`The balance on ${task.line.planName} (till ${formatDateIST(task.line.endAt)}) is given up and leaves the dues list. It is not counted as money collected. You can take this back on the member's page.`}
          actionLabel="Write off"
          placeholder="For example: moved to another city"
          onCancel={onCancel}
          onSubmit={async (reason) => (await run(() => post(`/api/owner/dues/${task.line.membershipId}`, { action: "write_off", reason }), `${formatINR(task.line.duePaise)} written off for ${task.name}`)) && onDone(null)}
        />
      );
    case "cancel":
      return (
        <ReasonPanel
          key={task.paymentId}
          title={`Cancel ${formatINR(task.amountPaise)} by ${PAYMENT_MODE_LABEL[task.mode]} from ${task.name}?`}
          text={`Use this when payment ${task.number} was entered by mistake. The number stays and shows "Cancelled", and ${formatINR(task.amountPaise)} is due again. If the money did come in and you are returning it, the owner gives it back instead.`}
          actionLabel="Cancel this payment"
          cancelLabel="Keep it"
          placeholder="For example: it was UPI, not cash"
          onCancel={onCancel}
          onSubmit={async (reason) => (await run(() => post<{ duesPaise: number }>(`/api/staff/payment/${task.paymentId}/cancel`, { reason }), (r) => `Payment ${task.number} cancelled. ${task.name} now owes ${formatINR(r.duesPaise)}.`)) && onDone(null)}
        />
      );
    case "refund":
      return (
        <RefundPanel
          key={task.paymentId}
          name={task.name}
          number={task.number}
          maxPaise={task.maxPaise}
          holders={task.holders}
          me={task.me}
          onCancel={onCancel}
          onSubmit={async (r) => finish(await run(() => post<{ papers: PaperLink[] }>(`/api/owner/payment/${task.paymentId}/refund`, r), `${formatINR(r.amountPaise)} given back to ${task.name}`), task)}
        />
      );
    case "undo_write_off":
      return (
        <ReasonPanel
          key={task.membershipId}
          title={`Ask ${task.name} for ${formatINR(task.amountPaise)} again?`}
          text={`The write-off on ${task.planName} is taken back and the money is due again.`}
          actionLabel="Take back the write-off"
          placeholder="For example: came back and will pay"
          onCancel={onCancel}
          onSubmit={async (reason) => (await run(() => post(`/api/owner/dues/${task.membershipId}`, { action: "undo", reason }), `${formatINR(task.amountPaise)} is due again from ${task.name}`)) && onDone(null)}
        />
      );
  }
}

/** Shown after a sale or payment: open the paper, or hand it over on WhatsApp. */
export function PaperNotice({ fresh, gym }: { fresh: FreshPapers; gym: string }) {
  if (fresh.papers.length === 0) return null;
  return (
    <Banner
      status="info"
      title={`${fresh.papers.map((p) => `${p.title} ${p.number}`).join(", ")} for ${fresh.name}`}
      endContent={
        <HStack gap={2} wrap="wrap">
          {fresh.papers.map((p) => (
            <Button key={p.number} label={`Open ${p.title.toLowerCase()}`} size="sm" href={p.link} target="_blank" rel="noopener noreferrer" />
          ))}
          {fresh.phone.startsWith("+") && <Button label="Send on WhatsApp" size="sm" variant="primary" href={waMeLink(fresh.phone, sharePapersText({ name: fresh.name, gym, papers: fresh.papers }))} target="_blank" rel="noopener noreferrer" />}
        </HStack>
      }
    />
  );
}
