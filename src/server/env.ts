/** Centralised, validated access to environment configuration. */

const isProd = process.env.NODE_ENV === "production";

const g = globalThis as unknown as { __roomoraEnvWarned?: boolean };

/**
 * Resolves the public base URL (scheme + host, no path or trailing slash). ROOMORA_URL wins;
 * on Render, the platform-provided RENDER_EXTERNAL_URL is used when ROOMORA_URL is unset.
 */
export function resolveAppUrl(e: Record<string, string | undefined>, production: boolean): string {
  const name = e.ROOMORA_URL ? "ROOMORA_URL" : "RENDER_EXTERNAL_URL";
  const raw = (e.ROOMORA_URL || e.RENDER_EXTERNAL_URL || "").trim();
  if (!raw) {
    if (production) throw new Error("Missing ROOMORA_URL (or RENDER_EXTERNAL_URL). Set it to the public https:// address of this site.");
    return `http://localhost:${e.PORT ?? 3000}`;
  }
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`${name} must be a full URL such as https://roomora.onrender.com`);
  }
  if (u.pathname !== "/" || u.search || u.hash) throw new Error(`${name} must be just the site address (e.g. https://roomora.onrender.com) — no path.`);
  const local = ["localhost", "127.0.0.1"].includes(u.hostname);
  if (production && u.protocol !== "https:" && !local) throw new Error(`${name} must use https:// in production (got ${u.protocol}//${u.host}).`);
  return u.origin;
}

/** Fails fast at boot with a clear message instead of failing on the first sign-in. */
export function validateProductionEnv(e: Record<string, string | undefined> = process.env) {
  const problems: string[] = [];
  let appUrl = "";
  try {
    appUrl = resolveAppUrl(e, true);
  } catch (err) {
    problems.push((err as Error).message);
  }
  const secret = e.BETTER_AUTH_SECRET ?? "";
  if (!secret) problems.push("Missing BETTER_AUTH_SECRET. Generate one with `npm run secret` (or Render's Generate button).");
  else if (secret.length < 32) problems.push("BETTER_AUTH_SECRET is too short; use at least 32 random characters (`npm run secret`).");
  if (!e.DATABASE_URL) problems.push("Missing DATABASE_URL (Supabase Session pooler connection string).");
  if (problems.length) throw new Error(`Roomora can't start — fix these environment variables:\n  - ${problems.join("\n  - ")}`);
  return { appUrl };
}

export const env = {
  isProd,
  /**
   * Public base URL. ROOMORA_URL wins (set it when you add a custom domain); on Render the
   * platform-provided RENDER_EXTERNAL_URL (https://<service>.onrender.com) is used otherwise.
   */
  get appUrl() {
    return resolveAppUrl(process.env, isProd);
  },
  get authSecret() {
    const v = process.env.BETTER_AUTH_SECRET;
    if (v) return v;
    if (isProd) throw new Error("Missing required environment variable BETTER_AUTH_SECRET.");
    if (!g.__roomoraEnvWarned) {
      g.__roomoraEnvWarned = true;
      console.warn("[env] BETTER_AUTH_SECRET is not set — using an insecure development secret.");
    }
    return "roomora-insecure-development-secret-change-me";
  },
  google:
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET }
      : null,
  /** NewPrep federation (OIDC). Entirely optional; Roomora runs without it. */
  newprep:
    process.env.NEWPREP_OIDC_DISCOVERY_URL && process.env.NEWPREP_OIDC_CLIENT_ID
      ? {
          discoveryUrl: process.env.NEWPREP_OIDC_DISCOVERY_URL,
          clientId: process.env.NEWPREP_OIDC_CLIENT_ID,
          clientSecret: process.env.NEWPREP_OIDC_CLIENT_SECRET,
          scopes: (process.env.NEWPREP_OIDC_SCOPES ?? "openid profile email").split(/\s+/).filter(Boolean),
          /** Origins allowed to embed Roomora in an iframe (space separated), e.g. https://newprep.com */
          frameAncestors: process.env.NEWPREP_FRAME_ANCESTORS ?? "",
        }
      : null,
  /**
   * Whether Roomora can actually deliver email. In production that needs a real provider
   * (RESEND_API_KEY); in development emails are printed to the console instead.
   */
  emailEnabled: Boolean(process.env.RESEND_API_KEY) || !isProd,
  /** Requiring verification is only possible when email can be delivered. */
  requireEmailVerification: process.env.ROOMORA_REQUIRE_EMAIL_VERIFICATION === "true" && (Boolean(process.env.RESEND_API_KEY) || !isProd),
};

export const PUBLIC_FEATURES = () => ({
  passwordReset: env.emailEnabled,
  google: Boolean(env.google),
  newprep: Boolean(env.newprep),
});
