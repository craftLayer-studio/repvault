import { post } from "./client";

export type DemoRole = "owner" | "desk" | "trainer";

/** Demo only: sign in to the demo gym as a role in one tap; returns the page to open. */
export async function enterDemo(role: DemoRole): Promise<string> {
  const r = await post<{ next: string }>("/api/demo/signin", { role });
  return r.next;
}
