import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle, readBody, reason } from "@/server/http";
import { requireStaff } from "@/server/session";
import { reopenDay } from "@/server/store/day-close";

/** Open a closed day again, so its entries can be put right and the cash counted once more. */
export async function POST(request: Request, ctx: RouteContext<"/api/owner/day/[id]/reopen">) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner"]);
    const why = reason(await readBody(request));
    return reopenDay(await getDb(), { orgId: s.orgId, staffId: s.staffId, closeId: (await ctx.params).id, reason: why });
  });
}
