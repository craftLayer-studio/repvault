import { getDb } from "@/server/db/client";
import { assertSameOrigin, bool, handle, readBody } from "@/server/http";
import { requireStaff } from "@/server/session";
import { askConsentAtDesk } from "@/server/store/customers";

/** The desk asked a member who never answered, such as one from an imported list. */
export async function POST(request: Request, ctx: RouteContext<"/api/staff/members/[id]/consent">) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner", "desk"]);
    const { id } = await ctx.params;
    const body = await readBody(request);
    return askConsentAtDesk(await getDb(), s.orgId, id, { service: bool(body, "service"), marketing: bool(body, "marketing") });
  });
}
