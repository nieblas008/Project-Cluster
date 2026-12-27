import { fileURLToPath } from "node:url";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "./schema.ts";

export type Db = NodePgDatabase<typeof schema>;

export function openDb(url: string): { db: Db; close: () => Promise<void> } {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  // An idle connection that drops must not take the office down.
  pool.on("error", (error) => console.error("[db]", error.message));
  return { db: drizzle(pool, { schema }), close: () => pool.end() };
}

/** The default folder is the one seen from this file. The bundle sits elsewhere, so it passes its own. */
export const migrateDb = (db: Db, folder = fileURLToPath(new URL("../../drizzle", import.meta.url))) =>
  migrate(db, { migrationsFolder: folder });

export * as tables from "./schema.ts";
