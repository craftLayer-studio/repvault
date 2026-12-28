import { PAYMENT_MODES } from "@/domain";
import { getDb } from "@/server/db/client";
import { assertSameOrigin, BadRequest, bool, handle, int, oneOf, optDay, optStr, personName, phone, readBody, str } from "@/server/http";
import { requireStaff } from "@/server/session";
import { sellMembership, type PaymentLine } from "@/server/store/sales";

const MAX_PAISE = 100_000_000;

function paymentLines(body: Record<string, unknown>): PaymentLine[] {
  if (!Array.isArray(body.payments)) throw new BadRequest("payments must be a list");
  return body.payments.map((p: unknown) => {
    if (typeof p !== "object" || p === null) throw new BadRequest("Each payment needs a mode and an amount");
    const line = p as Record<string, unknown>;
    return { mode: oneOf(line, "mode", PAYMENT_MODES), amountPaise: int(line, "amountPaise", 1, MAX_PAISE) };
  });
}

/** Sell a plan to a lead/member, or register a new member at the desk. The total comes from the plan, never from here. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const s = await requireStaff(["owner", "desk"]);
    const body = await readBody(request);
    const customerId = optStr(body, "customerId", 64);
    let newCustomer;
    if (!customerId) {
      if (typeof body.newCustomer !== "object" || body.newCustomer === null) throw new BadRequest("Pick a member or enter a new one");
      const n = body.newCustomer as Record<string, unknown>;
      newCustomer = { name: personName(n), phone: phone(n), consentService: bool(n, "consentService"), consentMarketing: bool(n, "consentMarketing"), sharesPhone: bool(n, "sharesPhone") };
    }
    const optInt = (key: string, max: number) => (body[key] === undefined ? undefined : int(body, key, 0, max));
    return sellMembership(await getDb(), {
      orgId: s.orgId,
      staffId: s.staffId,
      isOwner: s.role === "owner",
      customerId,
      newCustomer,
      planId: str(body, "planId", 64),
      startOn: optDay(body, "startOn"),
      waiveAdmission: bool(body, "waiveAdmission"),
      discountPaise: optInt("discountPaise", MAX_PAISE),
      discountReason: optStr(body, "discountReason", 200)?.trim(),
      bonusMonths: optInt("bonusMonths", 100),
      bonusDays: optInt("bonusDays", 1000),
      payments: paymentLines(body),
      dueOn: optDay(body, "dueOn"),
      shownTotalPaise: optInt("shownTotalPaise", MAX_PAISE),
    });
  });
}
