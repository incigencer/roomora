/** Centralised, validated access to environment configuration. */

const isProd = process.env.NODE_ENV === "production";

function required(name: string, devFallback?: string): string {
  const v = process.env[name];
  if (v) return v;
  if (!isProd && devFallback !== undefined) return devFallback;
  throw new Error(`Missing required environment variable ${name}. See .env.example.`);
}

const g = globalThis as unknown as { __roomoraEnvWarned?: boolean };

export const env = {
  isProd,
  /**
   * Public base URL. ROOMORA_URL wins (set it when you add a custom domain); on Render the
   * platform-provided RENDER_EXTERNAL_URL (https://<service>.onrender.com) is used otherwise.
   */
  get appUrl() {
    const v = process.env.ROOMORA_URL || process.env.RENDER_EXTERNAL_URL;
    if (v) return v.replace(/\/$/, "");
    return required("ROOMORA_URL", `http://localhost:${process.env.PORT ?? 3000}`);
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
