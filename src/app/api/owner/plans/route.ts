import { getDb } from "@/server/db/client";
import { assertSameOrigin, bool, handle, int, optStr, readBody, str } from "@/server/http";
import { requireStaff } from "@/server/session";
import { orgById } from "@/server/store/org";
import { savePlan } from "@/server/store/plans";

export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner"]);
    const body = await readBody(request);
    const db = await getDb();
    return savePlan(db, await orgById(db, s.orgId), {
      id: optStr(body, "id", 64),
      name: str(body, "name", 40).trim(),
      durationMonths: body.durationMonths == null ? null : int(body, "durationMonths", 1, 24),
      durationDays: body.durationDays == null ? null : int(body, "durationDays", 1, 730),
      finalPricePaise: int(body, "finalPricePaise", 100, 10_000_000),
      gstBp: int(body, "gstBp", 0, 1800),
      admissionPaise: body.admissionPaise === undefined ? 0 : int(body, "admissionPaise", 0, 10_000_000),
      active: body.active === undefined ? true : bool(body, "active"),
    });
  });
}
