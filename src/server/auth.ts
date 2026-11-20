import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { genericOAuth } from "better-auth/plugins";
import { and, eq } from "drizzle-orm";
import { getDb, type Database } from "./db";
import { account, profiles, session, user, userPreferences, verification } from "./db/schema";
import { env } from "./env";
import { sendEmail } from "./mailer";
import { AVATAR_COLORS } from "@/lib/avatar";

function slugify(input: string): string {
  return (
    input
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, "")
      .slice(0, 20) || "student"
  );
}

async function uniqueUsername(db: Database, base: string): Promise<string> {
  const root = slugify(base);
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? root : `${root}${Math.floor(1000 + Math.random() * 9000)}`;
    const taken = await db.select({ id: profiles.userId }).from(profiles).where(eq(profiles.username, candidate)).limit(1);
    if (taken.length === 0) return candidate;
  }
  return `${root}${crypto.randomUUID().slice(0, 8)}`;
}

/** Creates the Roomora profile + preferences rows that every account needs. Idempotent. */
export async function ensureProfile(db: Database, u: { id: string; name: string; email: string }) {
  const existing = await db.select({ id: profiles.userId }).from(profiles).where(eq(profiles.userId, u.id)).limit(1);
  if (existing.length === 0) {
    const username = await uniqueUsername(db, u.name || u.email.split("@")[0]);
    const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
    await db
      .insert(profiles)
      .values({ userId: u.id, username, displayName: (u.name || username).slice(0, 40), avatarColor: color })
      .onConflictDoNothing();
  }
  await db.insert(userPreferences).values({ userId: u.id }).onConflictDoNothing();
}

async function createAuth() {
  const db = await getDb();
  const trustedProviders = ["google"];

  return betterAuth({
    appName: "Roomora",
    baseURL: env.appUrl,
    secret: env.authSecret,
    database: drizzleAdapter(db, { provider: "pg", schema: { user, session, account, verification } }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      requireEmailVerification: env.requireEmailVerification,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      // Without a real email provider in production, password reset is switched off entirely
      // (the endpoint refuses and the UI hides it) rather than pretending to send a link.
      sendResetPassword: env.emailEnabled
        ? async ({ user: u, url }) => {
            await sendEmail({
              to: u.email,
              subject: "Reset your Roomora password",
              text: `Hi ${u.name},\n\nUse this link to choose a new password (valid for one hour):\n${url}\n\nIf you didn't ask for this, you can ignore this email.`,
            });
          }
        : undefined,
    },
    emailVerification: {
      sendOnSignUp: env.requireEmailVerification,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user: u, url }) => {
        await sendEmail({
          to: u.email,
          subject: "Verify your Roomora email",
          text: `Welcome to Roomora, ${u.name}!\n\nConfirm your email address:\n${url}`,
        });
      },
    },
    socialProviders: env.google ? { google: { ...env.google, prompt: "select_account" } } : {},
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders,
        // Never attach an external identity to a local account whose email nobody has proven.
        requireLocalEmailVerified: true,
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    rateLimit: {
      enabled: env.isProd || process.env.ROOMORA_RATE_LIMIT === "true",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 60, max: 5 },
        "/request-password-reset": { window: 300, max: 3 },
      },
    },
    advanced: {
      cookiePrefix: "roomora",
      useSecureCookies: env.appUrl.startsWith("https://"),
      // An embedded (iframe) NewPrep integration needs third-party cookies; see docs/NEWPREP_INTEGRATION.md.
      ...(env.newprep?.frameAncestors
        ? { defaultCookieAttributes: { sameSite: "none" as const, secure: true, partitioned: true } }
        : {}),
    },
    databaseHooks: {
      user: {
        create: {
          after: async (u) => {
            await ensureProfile(db, u);
          },
        },
      },
      account: {
        create: {
          before: async (acc) => {
            // Defence in depth for account federation: an external identity may only be
            // linked to an existing account that already proved ownership of its email.
            if (acc.providerId === "credential") return;
            const [owner] = await db.select().from(user).where(eq(user.id, acc.userId)).limit(1);
            const hasPassword = await db
              .select({ id: account.id })
              .from(account)
              .where(and(eq(account.userId, acc.userId), eq(account.providerId, "credential")))
              .limit(1);
            if (owner && !owner.emailVerified && hasPassword.length > 0) {
              throw new APIError("FORBIDDEN", { message: "Verify your email before linking another sign-in method." });
            }
          },
        },
      },
    },
    plugins: [
      ...(env.newprep
        ? [
            genericOAuth({
              config: [
                {
                  providerId: "newprep",
                  name: "NewPrep",
                  discoveryUrl: env.newprep.discoveryUrl,
                  clientId: env.newprep.clientId,
                  clientSecret: env.newprep.clientSecret,
                  scopes: env.newprep.scopes,
                  pkce: true,
                  requireIdTokenVerification: true,
                  mapProfileToUser: (profile) => {
                    const p = profile as Record<string, unknown>;
                    const verified = p.email_verified ?? p.emailVerified;
                    return {
                      // Only an explicit, provider-asserted verification allows linking to an existing account.
                      emailVerified: verified === true || verified === "true",
                      name: String(p.name ?? p.preferred_username ?? String(p.email ?? "student").split("@")[0]).slice(0, 60),
                    };
                  },
                },
              ],
            }),
          ]
        : []),
      nextCookies(),
    ],
  });
}

export type Auth = Awaited<ReturnType<typeof createAuth>>;

const g = globalThis as unknown as { __roomoraAuth?: Promise<Auth> };

export function getAuth(): Promise<Auth> {
  g.__roomoraAuth ??= createAuth();
  return g.__roomoraAuth;
}

export type SessionUser = { id: string; name: string; email: string; image?: string | null };

/** Resolves the signed-in user from request headers (cookies), or null. */
export async function getSessionFromHeaders(headers: Headers): Promise<{ user: SessionUser } | null> {
  const auth = await getAuth();
  const s = await auth.api.getSession({ headers });
  return s ? { user: s.user } : null;
}
