import { getDb } from "@/server/db/client";
import { BadRequest, handle, optStr, phone, readBody, str } from "@/server/http";
import { linkedMember, linkPhone } from "@/server/member-cookie";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { punchCards, selfCheckIn, SHOW_AT_DESK } from "@/server/store/checkins";
import { customerByAccessToken } from "@/server/store/customers";
import { orgByCheckinToken } from "@/server/store/org";

/** Entrance QR: one tap for a linked phone. A typed number is never looked up; it goes to the desk. */
export async function POST(request: Request) {
  return handle(async () => {
    rateLimit(`checkin:${clientIp(request)}`, 20, 60_000);
    const body = await readBody(request);
    const token = str(body, "token", 64);
    const db = await getDb();
    const isTyped = optStr(body, "phone", 20) !== undefined;
    if (isTyped || body.useDevice !== true) {
      if (!isTyped) throw new BadRequest("Enter your mobile number");
      phone(body);
      await orgByCheckinToken(db, token);
      return SHOW_AT_DESK;
    }
    const linked = await linkedMember();
    const r = linked ? await selfCheckIn(db, { checkinToken: token, accessToken: linked }) : null;
    if (!r || r.result === "not_found") return SHOW_AT_DESK;
    await linkPhone(r.accessToken);
    const { accessToken: _omit, ...rest } = r;
    void _omit;
    if (r.result === "expired" || r.result === "frozen") return rest;
    // The member's punch card, with today's stamp, for the confirmation screen.
    const c = await customerByAccessToken(db, r.accessToken);
    const card = (await punchCards(db, c.orgId, [c.id])).get(c.id) ?? [];
    return { ...rest, card };
  });
}
