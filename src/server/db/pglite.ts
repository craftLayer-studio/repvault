/*
 * PGlite (Postgres in WebAssembly) for local dev and tests. The Cloudflare Workers build aliases
 * this module to ./pglite-stub.ts (see next.config.ts), so PGlite and its WASM never reach the
 * Worker bundle.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import * as schema from "./schema";
import type { Db } from "./client";

export async function openPglite(dir: string | undefined, migrationsFolder: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  if (dir) mkdirSync(path.resolve(dir), { recursive: true });
  const db = drizzle(dir ? new PGlite(dir) : new PGlite(), { schema });
  await migrate(db, { migrationsFolder });
  return db as unknown as Db;
}
