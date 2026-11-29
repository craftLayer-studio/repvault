/* `pnpm db:migrate` applies the committed Drizzle migrations in ./drizzle to DATABASE_URL. */
import { migratePg, openPgDb } from "./client";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required (postgres://...)");
  const { db, pool } = await openPgDb(url, 1);
  await migratePg(db);
  await pool.end();
  console.log("Migrations applied.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
