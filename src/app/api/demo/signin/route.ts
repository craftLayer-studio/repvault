import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle, oneOf, readBody } from "@/server/http";
import { HOME_FOR_ROLE } from "@/server/pages";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { setSessionCookie } from "@/server/session";
import { demoStaffSession, type StaffSession } from "@/server/store/auth";

const ROLES: readonly StaffSession["role"][] = ["owner", "desk", "trainer"];

/** Demo mode only: one tap into the demo gym as owner, front desk or trainer, without the OTP step. */
export async function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    rateLimit(`demo-signin:${clientIp(request)}`, 30, 10 * 60_000);
    const role = oneOf(await readBody(request), "role", ROLES);
    const s = await demoStaffSession(await getDb(), role);
    await setSessionCookie(s);
    return { role: s.role, name: s.name, next: HOME_FOR_ROLE[s.role] };
  });
}
