import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle } from "@/server/http";
import { requireStaff } from "@/server/session";
import { undoImport } from "@/server/store/imports";

export async function POST(request: Request, ctx: RouteContext<"/api/owner/import/[id]/undo">) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner"]);
    const { id } = await ctx.params;
    return undoImport(await getDb(), { orgId: s.orgId, batchId: id });
  });
}
