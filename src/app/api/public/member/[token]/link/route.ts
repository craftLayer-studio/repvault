import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle } from "@/server/http";
import { linkPhone } from "@/server/member-cookie";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { customerByAccessToken } from "@/server/store/customers";

/** The member opened their own page on this phone: remember it for one-tap check-in. */
export async function POST(request: Request, ctx: RouteContext<"/api/public/member/[token]/link">) {
  return handle(async () => {
    assertSameOrigin(request);
    rateLimit(`link:${clientIp(request)}`, 30, 60_000);
    const { token } = await ctx.params;
    const c = await customerByAccessToken(await getDb(), token);
    await linkPhone(c.accessToken);
    return { ok: true };
  });
}
