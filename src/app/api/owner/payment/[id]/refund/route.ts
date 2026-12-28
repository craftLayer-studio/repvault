import { PAYMENT_MODES } from "@/domain";
import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle, int, oneOf, optStr, readBody, reason } from "@/server/http";
import { requireStaff } from "@/server/session";
import { refundPayment } from "@/server/store/corrections";

/** Give back all or part of a payment. Owner only, always with a reason. */
export async function POST(request: Request, ctx: RouteContext<"/api/owner/payment/[id]/refund">) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner"]);
    const body = await readBody(request);
    return refundPayment(await getDb(), {
      orgId: s.orgId,
      staffId: s.staffId,
      paymentId: (await ctx.params).id,
      amountPaise: int(body, "amountPaise", 1, 100_000_000),
      mode: oneOf(body, "mode", PAYMENT_MODES),
      reason: reason(body),
      paidBy: optStr(body, "paidBy", 64),
    });
  });
}
