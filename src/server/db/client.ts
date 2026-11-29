import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const MIGRATIONS = path.join(process.cwd(), "drizzle");

/** In-memory PGlite with migrations applied. Used by tests. */
export async function createMemoryDb(): Promise<Db> {
  const { openPglite } = await import("./pglite");
  return openPglite(undefined, MIGRATIONS);
}

/** Drizzle over node-postgres for `connectionString`. */
export async function openPgDb(connectionString: string, max = 10) {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const pool = new Pool({ connectionString, max });
  return { db: drizzle(pool, { schema }) as unknown as Db, pool };
}

/** Apply the committed Drizzle migrations to a node-postgres database. */
export async function migratePg(db: Db): Promise<void> {
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(db as any, { migrationsFolder: MIGRATIONS });
}

/**
 * On Cloudflare Workers the request context carries the HYPERDRIVE binding. Returns undefined on
 * plain Node (next dev, next start, scripts, tests).
 */
async function workersContext(): Promise<{ env: CloudflareEnv; ctx: object } | undefined> {
  if (!(globalThis as Record<symbol, unknown>)[Symbol.for("__cloudflare-context__")]) return undefined;
  const { getCloudflareContext } = await import("@opennextjs/cloudflare");
  const { env, ctx } = getCloudflareContext();
  return { env, ctx };
}

/** Per-request databases on Workers: Hyperdrive pools connections, so never share a client across requests. */
const perRequest = new WeakMap<object, Promise<Db>>();

/**
 * The app database on plain Node: node-postgres when DATABASE_URL is set, otherwise a PGlite file
 * DB under ./.data/pglite. Migrations run on first use.
 */
async function openNodeDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { db } = await openPgDb(url);
    await migratePg(db);
    return db;
  }
  const { openPglite } = await import("./pglite");
  return openPglite(process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite"), MIGRATIONS);
}

const g = globalThis as unknown as { __repvaultDb?: Promise<Db> };

/**
 * The app database. On Workers: a fresh pg pool over Hyperdrive for this request (migrations and
 * seeding are run ahead of time with `pnpm db:migrate` and `pnpm db:seed`). On Node: a
 * process-wide database (survives dev hot reloads) that seeds the demo gym into an empty DB.
 */
export async function getDb(): Promise<Db> {
  const cf = await workersContext();
  if (cf) {
    let db = perRequest.get(cf.ctx);
    if (!db) {
      db = openPgDb(cf.env.HYPERDRIVE.connectionString, 5).then((r) => r.db);
      perRequest.set(cf.ctx, db);
    }
    return db;
  }
  if (!g.__repvaultDb) {
    g.__repvaultDb = (async () => {
      const db = await openNodeDb();
      const { seedIfEmpty } = await import("./seed");
      await seedIfEmpty(db);
      return db;
    })().catch((err) => {
      g.__repvaultDb = undefined;
      throw err;
    });
  }
  return g.__repvaultDb;
}
