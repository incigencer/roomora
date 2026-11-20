import path from "node:path";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

type DbHandle = { db: Database; driver: "postgres" | "pglite"; close: () => Promise<void> };

/**
 * The custom server (server.ts, run by tsx) and the Next.js bundle load this module as two
 * separate instances in the same process. The handle lives on globalThis so both share one
 * connection pool — and, for the embedded dev database, one PGlite instance.
 */
const g = globalThis as unknown as { __roomoraDb?: Promise<DbHandle> };

async function connect(): Promise<DbHandle> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL_MAX ?? 10) });
    return { db: drizzlePg({ client: pool, schema }), driver: "postgres", close: () => pool.end() };
  }
  if (process.env.NODE_ENV === "production" && process.env.ROOMORA_ALLOW_EMBEDDED_DB !== "true") {
    throw new Error(
      "DATABASE_URL is not set. Production requires PostgreSQL (set ROOMORA_ALLOW_EMBEDDED_DB=true to override for demos).",
    );
  }
  // Local development without a Postgres server: embedded PGlite persisted on disk.
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  // Kept outside the project folder: the Next.js dev watcher would otherwise see every
  // database write as a source change and keep reloading the page.
  const { homedir } = await import("node:os");
  const dir = process.env.PGLITE_DIR || path.join(homedir(), ".roomora", path.basename(process.cwd()), "pglite");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(path.dirname(dir), { recursive: true });
  const client = new PGlite(dir);
  await client.waitReady;
  const db = drizzle({ client, schema }) as unknown as Database;
  return { db, driver: "pglite", close: () => client.close() };
}

export function getDbHandle(): Promise<DbHandle> {
  g.__roomoraDb ??= connect();
  return g.__roomoraDb;
}

export async function getDb(): Promise<Database> {
  return (await getDbHandle()).db;
}

export async function runMigrations(): Promise<void> {
  const handle = await getDbHandle();
  const migrationsFolder = path.join(process.cwd(), "drizzle");
  if (handle.driver === "postgres") {
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(handle.db, { migrationsFolder });
  } else {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(handle.db as never, { migrationsFolder });
  }
}

export { schema };
