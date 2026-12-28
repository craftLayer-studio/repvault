import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle, int, readBody } from "@/server/http";
import { requireStaff } from "@/server/session";
import { orgById } from "@/server/store/org";
import { addStarterPlans } from "@/server/store/plans";

/** Fill an empty price list from the monthly price. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner"]);
    const monthly = int(await readBody(request), "monthlyPaise", 100, 1_000_000);
    const db = await getDb();
    return { added: (await addStarterPlans(db, await orgById(db, s.orgId), monthly)).length };
  });
}
