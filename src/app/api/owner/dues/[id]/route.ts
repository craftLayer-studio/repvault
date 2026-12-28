import { getDb } from "@/server/db/client";
import { assertSameOrigin, BadRequest, handle, oneOf, readBody, str } from "@/server/http";
import { requireStaff } from "@/server/session";
import { undoWriteOff, writeOffDue } from "@/server/store/payments";

/** Write off what is due on one membership, or take that back. Owner only, always with a reason. */
export async function POST(request: Request, ctx: RouteContext<"/api/owner/dues/[id]">) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner"]);
    const body = await readBody(request);
    const action = oneOf(body, "action", ["write_off", "undo"] as const);
    const reason = str(body, "reason", 200).trim();
    if (!reason) throw new BadRequest("Write a reason");
    const input = { orgId: s.orgId, staffId: s.staffId, membershipId: (await ctx.params).id, reason };
    return action === "write_off" ? writeOffDue(await getDb(), input) : undoWriteOff(await getDb(), input);
  });
}
