import { describe, expect, it } from "vitest";
import { resolveAppUrl, validateProductionEnv } from "@/server/env";

const secret = "x".repeat(44);
const db = "postgresql://postgres.ref:pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres";

describe("resolveAppUrl", () => {
  it("prefers ROOMORA_URL and normalizes a trailing slash", () => {
    expect(resolveAppUrl({ ROOMORA_URL: "https://study.example.com/", RENDER_EXTERNAL_URL: "https://roomora.onrender.com" }, true)).toBe("https://study.example.com");
  });

  it("falls back to Render's RENDER_EXTERNAL_URL", () => {
    expect(resolveAppUrl({ RENDER_EXTERNAL_URL: "https://roomora-abc1.onrender.com" }, true)).toBe("https://roomora-abc1.onrender.com");
  });

  it("rejects http, paths and junk in production", () => {
    expect(() => resolveAppUrl({ ROOMORA_URL: "http://roomora.onrender.com" }, true)).toThrow(/https/);
    expect(() => resolveAppUrl({ ROOMORA_URL: "https://roomora.onrender.com/dashboard" }, true)).toThrow(/no path/);
    expect(() => resolveAppUrl({ ROOMORA_URL: "roomora.onrender.com" }, true)).toThrow(/full URL/);
    expect(() => resolveAppUrl({}, true)).toThrow(/Missing ROOMORA_URL/);
  });

  it("defaults to localhost in development", () => {
    expect(resolveAppUrl({ PORT: "4000" }, false)).toBe("http://localhost:4000");
  });
});

describe("validateProductionEnv", () => {
  it("accepts a complete Render configuration", () => {
    expect(validateProductionEnv({ RENDER_EXTERNAL_URL: "https://roomora.onrender.com", BETTER_AUTH_SECRET: secret, DATABASE_URL: db })).toEqual({
      appUrl: "https://roomora.onrender.com",
    });
  });

  it("lists every problem at once without echoing secret values", () => {
    let message = "";
    try {
      validateProductionEnv({ ROOMORA_URL: "http://x.com", BETTER_AUTH_SECRET: "short-secret-value" });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/https/);
    expect(message).toMatch(/too short/);
    expect(message).toMatch(/DATABASE_URL/);
    expect(message).not.toContain("short-secret-value");
  });
});
