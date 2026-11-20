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
  get appUrl() {
    return required("ROOMORA_URL", `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/$/, "");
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
  requireEmailVerification: process.env.ROOMORA_REQUIRE_EMAIL_VERIFICATION === "true",
  demoMode: process.env.ROOMORA_DEMO_MODE === "true",
};

export const PUBLIC_FEATURES = () => ({
  google: Boolean(env.google),
  newprep: Boolean(env.newprep),
  demoMode: env.demoMode,
});
