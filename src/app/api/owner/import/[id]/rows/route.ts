import { getDb } from "@/server/db/client";
import { requireStaff } from "@/server/session";
import { StoreError } from "@/server/store/errors";
import { rowsToFixCsv } from "@/server/store/imports";

/** The rows of one import that were not saved, as a CSV to fix and import again. */
export async function GET(_request: Request, ctx: RouteContext<"/api/owner/import/[id]/rows">) {
  try {
    const s = await requireStaff(["owner"]);
    const { id } = await ctx.params;
    const csv = await rowsToFixCsv(await getDb(), s.orgId, id);
    if (csv === null) return Response.json({ error: "There are no rows to download. They are kept for 30 days." }, { status: 404 });
    // The byte order mark makes Excel read the file as UTF-8.
    return new Response(`\uFEFF${csv}`, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="rows-to-fix.csv"', "cache-control": "no-store" } });
  } catch (err) {
    if (err instanceof StoreError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
