import { getDb } from "@/server/db/client";
import { assertSameOrigin, BadRequest, bool, handle, int, optStr, phone, readBody, str } from "@/server/http";
import { requireStaff } from "@/server/session";
import { updateGym } from "@/server/store/org";

/** Save the gym's own details and its answer about GST. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner"]);
    const body = await readBody(request);
    if (typeof body.gstRegistered !== "boolean") throw new BadRequest("Say whether the gym is registered for GST");
    await updateGym(await getDb(), s.orgId, {
      name: str(body, "name", 80).trim(),
      city: str(body, "city", 60).trim(),
      address: optStr(body, "address", 200)?.trim() ?? "",
      upiVpa: str(body, "upiVpa", 100).trim(),
      whatsapp: phone(body, "whatsapp"),
      gstRegistered: bool(body, "gstRegistered"),
      gstin: optStr(body, "gstin", 20) ?? null,
      receiptPrefix: optStr(body, "receiptPrefix", 10) ?? "",
      deskDiscountBp: int(body, "deskDiscountBp", 0, 10_000),
      serviceCode: str(body, "serviceCode", 8).trim(),
    });
    return { ok: true };
  });
}
