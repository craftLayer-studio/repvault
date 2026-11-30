import { getDb } from "@/server/db/client";
import { BadRequest, handle, optStr, readBody, str } from "@/server/http";
import { rememberMember, rememberedMember } from "@/server/member-cookie";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { punchCards, selfCheckIn } from "@/server/store/checkins";
import { customerByAccessToken } from "@/server/store/customers";
import { normalizeIndianPhone } from "@/domain";

/** Entrance QR: check in by phone, or one tap for a remembered device. */
export async function POST(request: Request) {
  return handle(async () => {
    rateLimit(`checkin:${clientIp(request)}`, 20, 60_000);
    const body = await readBody(request);
    const token = str(body, "token", 64);
    const raw = optStr(body, "phone", 20);
    let phone: string | undefined;
    if (raw) {
      phone = normalizeIndianPhone(raw) ?? undefined;
      if (!phone) throw new BadRequest("Enter a valid 10-digit Indian mobile number");
    }
    const accessToken = body.useDevice === true ? await rememberedMember() : undefined;
    if (!phone && !accessToken) throw new BadRequest("Enter your mobile number");
    const db = await getDb();
    const r = await selfCheckIn(db, { checkinToken: token, phone, accessToken });
    if (r.result === "not_found") return r;
    await rememberMember(r.accessToken);
    const { accessToken: _omit, ...rest } = r;
    void _omit;
    if (r.result === "expired") return rest;
    // The member's punch card, with today's stamp, for the confirmation screen.
    const c = await customerByAccessToken(db, r.accessToken);
    const card = (await punchCards(db, c.orgId, [c.id])).get(c.id) ?? [];
    return { ...rest, card };
  });
}
