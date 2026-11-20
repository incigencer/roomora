import path from "node:path";
import { sql } from "drizzle-orm";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { buildPgConfig } from "./pg-config";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

type DbHandle =
  | { db: Database; driver: "postgres"; pool: import("pg").Pool; close: () => Promise<void> }
  | { db: Database; driver: "pglite"; close: () => Promise<void> };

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
    const { warnings, ...config } = buildPgConfig(url);
    for (const w of warnings) console.warn(`[db] ${w}`);
    const pool = new Pool(config);
    // An idle client dropped by the pooler must not crash the process.
    pool.on("error", (err) => console.error("[db] idle client error:", err.message));
    return { db: drizzlePg({ client: pool, schema }), driver: "postgres", pool, close: () => pool.end() };
  }
  if (process.env.NODE_ENV === "production") {
    // Never fall back to a local database file in production: user data must live in Postgres.
    throw new Error("DATABASE_URL is not set. Production requires a PostgreSQL connection string (see .env.example).");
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

/** Arbitrary constant identifying Roomora's migration lock. */
const MIGRATION_LOCK_ID = 727_466_201;

/**
 * Applies pending migrations from ./drizzle. Safe to run on every boot: drizzle records
 * applied migrations in drizzle.__drizzle_migrations and skips them. On Postgres a
 * session-level advisory lock serializes concurrent boots (e.g. during a zero-downtime
 * deploy both the old and new instance may start), so a migration never runs twice at once.
 */
export async function runMigrations(): Promise<void> {
  const handle = await getDbHandle();
  const migrationsFolder = path.join(process.cwd(), "drizzle");
  if (handle.driver === "pglite") {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(handle.db as never, { migrationsFolder });
    return;
  }
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const lockClient = await handle.pool.connect();
  try {
    await lockClient.query("select pg_advisory_lock($1)", [MIGRATION_LOCK_ID]);
    try {
      await migrate(handle.db, { migrationsFolder });
    } catch (e) {
      // Belt and braces: if another process applied the same migration first (e.g. a pooler that
      // doesn't keep session locks), the retry sees it recorded and skips it.
      console.warn("[db] migration attempt failed, retrying once:", (e as Error).message.split("\n")[0]);
      await new Promise((r) => setTimeout(r, 2000));
      await migrate(handle.db, { migrationsFolder });
    }
  } finally {
    await lockClient.query("select pg_advisory_unlock($1)", [MIGRATION_LOCK_ID]).catch(() => undefined);
    lockClient.release();
  }
}

/** Cheap connectivity check for the health endpoint. */
export async function pingDb(): Promise<void> {
  await (await getDb()).execute(sql`select 1`);
}

export { schema };
