import { PAYMENT_MODES } from "@/domain";
import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle, int, oneOf, optStr, readBody, str } from "@/server/http";
import { requireStaff } from "@/server/session";
import { recordPayment } from "@/server/store/payments";

export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner", "desk"]);
    const body = await readBody(request);
    return recordPayment(await getDb(), {
      orgId: s.orgId,
      staffId: s.staffId,
      customerId: str(body, "customerId", 64),
      membershipId: optStr(body, "membershipId", 64),
      amountPaise: int(body, "amountPaise", 1, 100_000_000),
      mode: oneOf(body, "mode", PAYMENT_MODES),
    });
  });
}
