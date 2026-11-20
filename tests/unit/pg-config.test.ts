import { describe, expect, it } from "vitest";
import { buildPgConfig } from "@/server/db/pg-config";

const pooler = "postgresql://postgres.abcdefghijklmnop:pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres";

describe("buildPgConfig", () => {
  it("uses TLS for Supabase and strips sslmode so pg doesn't force full verification", () => {
    const c = buildPgConfig(`${pooler}?sslmode=require`, { NODE_ENV: "production" });
    expect(c.connectionString).not.toContain("sslmode");
    expect(c.ssl).toEqual({ rejectUnauthorized: false });
    expect(c.max).toBe(5);
    expect(c.warnings).toEqual([]);
  });

  it("verifies the certificate when a CA is provided (with escaped newlines)", () => {
    const c = buildPgConfig(pooler, { DATABASE_SSL_CA: "-----BEGIN CERTIFICATE-----\\nabc\\n-----END CERTIFICATE-----" });
    expect(c.ssl).toEqual({ ca: "-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----", rejectUnauthorized: true });
  });

  it("disables TLS for local Postgres", () => {
    expect(buildPgConfig("postgres://u:p@localhost:5432/db", {}).ssl).toBe(false);
    expect(buildPgConfig("postgres://u:p@db.internal:5432/db", { DATABASE_SSL: "disable" }).ssl).toBe(false);
  });

  it("warns about the transaction pooler and the IPv6-only direct host", () => {
    expect(buildPgConfig(pooler.replace(":5432", ":6543"), {}).warnings[0]).toMatch(/Session pooler/);
    expect(buildPgConfig("postgresql://postgres:pw@db.abcdefghijklmnop.supabase.co:5432/postgres", {}).warnings[0]).toMatch(/IPv6/);
  });

  it("rejects malformed URLs without echoing them", () => {
    expect(() => buildPgConfig("not a url")).toThrow(/valid postgres/);
    expect(() => buildPgConfig("mysql://x@y/z")).toThrow(/postgres:\/\//);
  });
});
