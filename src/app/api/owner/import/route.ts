import { getDb } from "@/server/db/client";
import { assertSameOrigin, BadRequest, bool, handle, optStr, readBody } from "@/server/http";
import { IMPORT_BODY_BYTES, importRowsFrom, planChoicesFrom } from "@/server/import-body";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { requireStaff } from "@/server/session";
import { importMembers } from "@/server/store/imports";
import { orgById } from "@/server/store/org";

/** The demo database is shared by every visitor, so one list there stays small. */
const DEMO_MAX_ROWS = 300;

/** Save the good rows of a list. The rows are checked again on the server; nothing from the preview is trusted. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner"]);
    rateLimit(`import:${s.orgId}:${clientIp(request)}`, 20, 10 * 60_000);
    const body = await readBody(request, IMPORT_BODY_BYTES);
    const rows = importRowsFrom(body);
    const db = await getDb();
    if ((await orgById(db, s.orgId)).isDemo && rows.length > DEMO_MAX_ROWS) throw new BadRequest(`The demo takes up to ${DEMO_MAX_ROWS} rows at a time`);
    return importMembers(db, { orgId: s.orgId, staffId: s.staffId, rows, planChoices: planChoicesFrom(body), fileName: optStr(body, "fileName", 120), agreed: bool(body, "agreed") });
  });
}
