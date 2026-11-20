"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check } from "lucide-react";
import { updatePreferencesAction, updateProfileAction } from "@/app/actions";
import { authClient } from "@/lib/auth-client";
import { AVATAR_COLORS } from "@/lib/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldError, FieldHint, Input, Label, Switch } from "@/components/ui/input";
import { Spinner } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { UserAvatar } from "@/components/user-avatar";
import { cn } from "@/lib/utils";

export interface SettingsData {
  displayName: string;
  username: string;
  avatarColor: string;
  image: string | null;
  email: string;
  theme: "system" | "light" | "dark";
  taskVisibility: "private" | "progress" | "tasks";
  followGroupTimer: boolean;
  providers: string[];
  available: { google: boolean; newprep: boolean };
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card className="grid gap-6 p-6 md:grid-cols-[220px_1fr]">
      <div>
        <h2 className="text-[15px] font-bold text-ink">{title}</h2>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </Card>
  );
}

function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string; hint?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-2 sm:grid-cols-3">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn("rounded-xl border p-3 text-left transition-colors", value === o.id ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong")}
        >
          <span className="block text-[13px] font-semibold text-ink">{o.label}</span>
          {o.hint && <span className="mt-0.5 block text-[11px] leading-snug text-muted">{o.hint}</span>}
        </button>
      ))}
    </div>
  );
}

const SWATCH: Record<string, string> = {
  lavender: "bg-lavender",
  sage: "bg-sage",
  peach: "bg-peach",
  pink: "bg-pink",
  sky: "bg-sky",
  butter: "bg-butter",
};

export function SettingsForm({ data }: { data: SettingsData }) {
  const router = useRouter();
  const toast = useToast();
  const [profile, setProfile] = useState({ displayName: data.displayName, username: data.username, avatarColor: data.avatarColor });
  const [profileError, setProfileError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [prefs, setPrefs] = useState({ theme: data.theme, taskVisibility: data.taskVisibility, followGroupTimer: data.followGroupTimer });
  const [pw, setPw] = useState({ current: "", next: "" });
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSaving, setPwSaving] = useState(false);

  async function savePref<K extends keyof typeof prefs>(key: K, value: (typeof prefs)[K]) {
    const prev = prefs;
    setPrefs({ ...prefs, [key]: value });
    if (key === "theme") {
      const resolved = value === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : (value as string);
      document.documentElement.dataset.theme = resolved;
    }
    const res = await updatePreferencesAction({ [key]: value });
    if (!res.ok) {
      setPrefs(prev);
      toast(res.error, "error");
    } else toast("Saved", "success");
  }

  return (
    <div className="space-y-4">
      <Section title="Profile" description="How you appear to others in study rooms. Your email is never shown.">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            setProfileError(null);
            const res = await updateProfileAction(profile);
            setSaving(false);
            if (!res.ok) return setProfileError(res.error);
            toast("Profile updated", "success");
            router.refresh();
          }}
        >
          <div className="flex items-center gap-4">
            <UserAvatar name={profile.displayName || "?"} color={profile.avatarColor} image={data.image} size="lg" />
            <div role="radiogroup" aria-label="Avatar color" className="flex flex-wrap gap-2">
              {AVATAR_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={profile.avatarColor === c}
                  aria-label={c}
                  onClick={() => setProfile({ ...profile, avatarColor: c })}
                  className={cn("grid size-8 place-items-center rounded-full border-2", SWATCH[c], profile.avatarColor === c ? "border-ink-soft" : "border-transparent")}
                >
                  {profile.avatarColor === c && <Check className="size-3.5 text-ink-soft" />}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="displayName">Display name</Label>
              <Input id="displayName" value={profile.displayName} maxLength={40} required onChange={(e) => setProfile({ ...profile, displayName: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="username">Username</Label>
              <Input id="username" value={profile.username} maxLength={20} required pattern="[a-z0-9_]{3,20}" onChange={(e) => setProfile({ ...profile, username: e.target.value.toLowerCase() })} />
              <FieldHint>Lowercase letters, numbers and underscores.</FieldHint>
            </div>
          </div>
          <FieldError>{profileError}</FieldError>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner />} Save profile
          </Button>
        </form>
      </Section>

      <Section title="Study preferences">
        <div className="space-y-5">
          <label className="flex items-center justify-between gap-4">
            <span>
              <span className="block text-[13px] font-semibold text-ink">Count group timer focus as my study time</span>
              <span className="block text-xs text-muted">When on, focus blocks of a room&apos;s shared timer count toward your stats while you&apos;re in the room. Overlapping time is never counted twice.</span>
            </span>
            <Switch label="Count group timer focus" checked={prefs.followGroupTimer} onCheckedChange={(v) => savePref("followGroupTimer", v)} />
          </label>
          <div>
            <Label>Appearance</Label>
            <Choice
              label="Appearance"
              value={prefs.theme}
              onChange={(v) => savePref("theme", v)}
              options={[
                { id: "light", label: "Light" },
                { id: "dark", label: "Dark" },
                { id: "system", label: "Match device" },
              ]}
            />
          </div>
        </div>
      </Section>

      <Section title="Privacy" description="Roomora keeps your notes and tasks private unless you choose to share progress.">
        <Label>Show my tasks to people in my rooms</Label>
        <Choice
          label="Task visibility"
          value={prefs.taskVisibility}
          onChange={(v) => savePref("taskVisibility", v)}
          options={[
            { id: "private", label: "Only me", hint: "Nothing is shared" },
            { id: "progress", label: "Progress", hint: "e.g. “3/5 done”" },
            { id: "tasks", label: "Tasks", hint: "Titles and progress" },
          ]}
        />
        <FieldHint className="mt-3">Notes are always private. Others in a room can see your name, avatar and whether you&apos;re focusing or on a break.</FieldHint>
      </Section>

      <Section title="Account" description={`Signed in as ${data.email}`}>
        <div className="space-y-6">
          {data.providers.includes("credential") && (
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setPwSaving(true);
                setPwError(null);
                const { error } = await authClient.changePassword({ currentPassword: pw.current, newPassword: pw.next, revokeOtherSessions: true });
                setPwSaving(false);
                if (error) return setPwError(error.message ?? "Couldn't change your password.");
                setPw({ current: "", next: "" });
                toast("Password changed. Other devices were signed out.", "success");
              }}
            >
              <p className="text-[13px] font-semibold text-ink">Change password</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input type="password" placeholder="Current password" aria-label="Current password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required />
                <Input type="password" placeholder="New password" aria-label="New password" autoComplete="new-password" minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required />
              </div>
              <FieldError>{pwError}</FieldError>
              <Button type="submit" variant="secondary" disabled={pwSaving}>
                {pwSaving && <Spinner />} Update password
              </Button>
            </form>
          )}

          <div>
            <p className="mb-2 text-[13px] font-semibold text-ink">Sign-in methods</p>
            <ul className="divide-y divide-line rounded-2xl border border-line">
              <ProviderRow name="Email & password" connected={data.providers.includes("credential")} />
              {(data.available.google || data.providers.includes("google")) && (
                <ProviderRow name="Google" connected={data.providers.includes("google")} onConnect={() => authClient.linkSocial({ provider: "google", callbackURL: "/settings" })} />
              )}
              {(data.available.newprep || data.providers.includes("newprep")) && (
                <ProviderRow name="NewPrep" connected={data.providers.includes("newprep")} onConnect={() => authClient.linkSocial({ provider: "newprep", callbackURL: "/settings" })} />
              )}
            </ul>
          </div>

          <Button
            variant="outline"
            onClick={async () => {
              await authClient.revokeOtherSessions();
              toast("Signed out of all other devices.", "success");
            }}
          >
            Sign out of other devices
          </Button>
        </div>
      </Section>
    </div>
  );
}

function ProviderRow({ name, connected, onConnect }: { name: string; connected: boolean; onConnect?: () => void }) {
  return (
    <li className="flex items-center justify-between px-4 py-3 text-sm">
      <span className="font-medium text-ink">{name}</span>
      {connected ? (
        <span className="flex items-center gap-1 text-xs font-semibold text-sage-strong">
          <Check className="size-3.5" /> Connected
        </span>
      ) : onConnect ? (
        <Button size="sm" variant="secondary" onClick={onConnect}>
          Connect
        </Button>
      ) : (
        <span className="text-xs text-muted">Not set</span>
      )}
    </li>
  );
}
