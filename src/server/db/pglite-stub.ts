/* Stand-in for ./pglite.ts in the Cloudflare Workers build: PGlite is not shipped to Workers. */
import type { Db } from "./client";

export async function openPglite(_dir: string | undefined, _migrationsFolder: string): Promise<Db> {
  void _dir;
  void _migrationsFolder;
  throw new Error("PGlite is not available on Cloudflare Workers; use the HYPERDRIVE binding.");
}
