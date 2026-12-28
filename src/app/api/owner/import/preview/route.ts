import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle, readBody } from "@/server/http";
import { IMPORT_BODY_BYTES, importRowsFrom, planChoicesFrom } from "@/server/import-body";
import { requireStaff } from "@/server/session";
import { previewImport } from "@/server/store/imports";

/** Check a list without saving it. The page already has the cells, so the reply holds only the outcome. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner"]);
    const body = await readBody(request, IMPORT_BODY_BYTES);
    const { rows, unknownPlans } = await previewImport(await getDb(), { orgId: s.orgId, rows: importRowsFrom(body), planChoices: planChoicesFrom(body) });
    return {
      unknownPlans,
      rows: rows.map((r) => ({ rowNo: r.rowNo, status: r.status, problem: r.problem, note: r.note, endAt: r.member?.endAt, duesPaise: r.member ? r.member.totalPaise - r.member.paidPaise : 0 })),
    };
  });
}
