import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { SettingsForm } from "@/components/settings-form";
import { getDb } from "@/server/db";
import { account } from "@/server/db/schema";
import { PUBLIC_FEATURES } from "@/server/env";
import { requireViewer } from "@/server/session";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const v = await requireViewer("/settings");
  const accounts = await (await getDb()).select({ providerId: account.providerId }).from(account).where(eq(account.userId, v.id));
  const f = PUBLIC_FEATURES();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">Settings</h1>
        <p className="mt-1 text-[15px] text-ink-soft">Your profile, preferences and privacy.</p>
      </div>
      <SettingsForm
        data={{
          displayName: v.displayName,
          username: v.username,
          avatarColor: v.avatarColor,
          image: v.image,
          email: v.email,
          theme: v.prefs.theme,
          taskVisibility: v.prefs.taskVisibility,
          followGroupTimer: v.prefs.followGroupTimer,
          providers: accounts.map((a) => a.providerId),
          available: { google: f.google, newprep: f.newprep },
        }}
      />
    </div>
  );
}
