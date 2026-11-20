import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { profiles, userPreferences } from "./db/schema";
import { ensureProfile, getSessionFromHeaders } from "./auth";

export interface Viewer {
  id: string;
  email: string;
  image: string | null;
  displayName: string;
  username: string;
  avatarColor: string;
  prefs: typeof userPreferences.$inferSelect;
}

/** The signed-in viewer for this request (memoized per request), or null. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const session = await getSessionFromHeaders(await headers());
  if (!session) return null;
  const db = await getDb();
  const load = () =>
    db
      .select({ p: profiles, prefs: userPreferences })
      .from(profiles)
      .innerJoin(userPreferences, eq(userPreferences.userId, profiles.userId))
      .where(eq(profiles.userId, session.user.id))
      .limit(1);
  let [row] = await load();
  if (!row) {
    await ensureProfile(db, session.user);
    [row] = await load();
  }
  return {
    id: session.user.id,
    email: session.user.email,
    image: session.user.image ?? null,
    displayName: row.p.displayName,
    username: row.p.username,
    avatarColor: row.p.avatarColor,
    prefs: row.prefs,
  };
});

/** For pages: redirects to sign-in when signed out. */
export async function requireViewer(returnTo?: string): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect(returnTo ? `/sign-in?next=${encodeURIComponent(returnTo)}` : "/sign-in");
  return viewer;
}

/** For server actions: throws when signed out. */
export async function actionViewer(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) throw new Error("You need to sign in again.");
  return viewer;
}
