import { getDb } from "@/server/db/client";
import { assertSameOrigin, bool, handle, readBody } from "@/server/http";
import { requireStaff } from "@/server/session";
import { matchPayment } from "@/server/store/day-close";

/** Tick a UPI, card or bank payment as found in the bank app, or take the tick back. */
export async function POST(request: Request, ctx: RouteContext<"/api/staff/payment/[id]/match">) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner", "desk"]);
    const isMatched = bool(await readBody(request), "isMatched");
    return matchPayment(await getDb(), { orgId: s.orgId, staffId: s.staffId, isOwner: s.role === "owner", paymentId: (await ctx.params).id, isMatched });
  });
}
