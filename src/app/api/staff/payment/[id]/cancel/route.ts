import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle, readBody, reason } from "@/server/http";
import { requireStaff } from "@/server/session";
import { cancelPayment } from "@/server/store/corrections";

/** Cancel a payment entered by mistake. The front desk: their own, on the same day. The owner: any. */
export async function POST(request: Request, ctx: RouteContext<"/api/staff/payment/[id]/cancel">) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner", "desk"]);
    const why = reason(await readBody(request));
    return cancelPayment(await getDb(), { orgId: s.orgId, staffId: s.staffId, isOwner: s.role === "owner", paymentId: (await ctx.params).id, reason: why });
  });
}
