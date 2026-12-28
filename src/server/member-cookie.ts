import { cookies } from "next/headers";
import { secureCookies } from "./config";

/**
 * Links this phone to a member, so the next entrance scan is one tap. Set only when the member opens
 * their own page: holding that private link is what shows the phone is theirs.
 */
export const MEMBER_COOKIE = "rv_linked_member";

/** Set by earlier versions for anyone who typed a member's number, so it proves nothing. Never read. */
const TYPED_PHONE_COOKIE = "rv_member";

export async function linkPhone(accessToken: string): Promise<void> {
  const jar = await cookies();
  jar.set(MEMBER_COOKIE, accessToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(),
    path: "/",
    maxAge: 180 * 24 * 60 * 60,
  });
  jar.delete(TYPED_PHONE_COOKIE);
}

export async function linkedMember(): Promise<string | undefined> {
  return (await cookies()).get(MEMBER_COOKIE)?.value;
}
