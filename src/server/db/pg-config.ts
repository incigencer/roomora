import type { PoolConfig } from "pg";

/**
 * Builds node-postgres pool options from DATABASE_URL.
 *
 * Supabase: use the **Session pooler** connection string (IPv4, port 5432). The direct
 * connection host is IPv6-only and the transaction pooler (port 6543) breaks session
 * features such as the advisory lock used for migrations.
 *
 * TLS: `pg` treats `sslmode=require` in a URL as full certificate verification, which
 * fails against Supabase's private CA. So SSL params are stripped from the URL and TLS is
 * configured explicitly:
 *  - DATABASE_SSL_CA set  → encrypted + certificate verified against that CA (PEM text)
 *  - DATABASE_SSL=disable → no TLS (local Postgres only)
 *  - otherwise            → encrypted; remote hosts default to TLS without CA verification
 */
export function buildPgConfig(rawUrl: string, e: Record<string, string | undefined> = process.env): PoolConfig & { warnings: string[] } {
  const warnings: string[] = [];
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("DATABASE_URL is not a valid postgres:// connection string.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must start with postgres:// or postgresql://");
  }
  for (const p of ["sslmode", "sslrootcert", "sslcert", "sslkey", "uselibpqcompat", "pgbouncer"]) url.searchParams.delete(p);

  if (url.hostname.endsWith(".supabase.com") && url.port === "6543") {
    warnings.push("DATABASE_URL points at Supabase's transaction pooler (port 6543). Use the Session pooler (port 5432) instead.");
  }
  if (/^db\.[a-z0-9]+\.supabase\.co$/.test(url.hostname)) {
    warnings.push("DATABASE_URL uses Supabase's direct host, which is IPv6-only. On Render use the Session pooler string (…pooler.supabase.com:5432).");
  }

  const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  const ca = e.DATABASE_SSL_CA?.trim().replace(/\\n/g, "\n");
  let ssl: PoolConfig["ssl"];
  if (e.DATABASE_SSL === "disable" || (local && !ca && e.DATABASE_SSL !== "require")) ssl = false;
  else if (ca) ssl = { ca, rejectUnauthorized: true };
  else ssl = { rejectUnauthorized: false };

  const max = Number(e.DATABASE_POOL_MAX ?? (e.NODE_ENV === "production" ? 5 : 10));
  return {
    connectionString: url.toString(),
    ssl,
    max: Number.isFinite(max) && max > 0 ? max : 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
    application_name: "roomora",
    warnings,
  };
}
