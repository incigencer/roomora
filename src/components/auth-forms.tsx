"use client";

import Link from "next/link";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { FieldError, FieldHint, Input, Label } from "@/components/ui/input";
import { Spinner } from "@/components/ui/states";

export interface AuthFeatures {
  google: boolean;
  newprep: boolean;
  /** False when no email provider is configured: reset links can't be delivered. */
  passwordReset?: boolean;
}

/** Only same-site relative paths are accepted as post-login destinations. */
export function safeNext(next: string | null | undefined, fallback = "/dashboard") {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z" />
    </svg>
  );
}

function ProviderButtons({ features, next }: { features: AuthFeatures; next: string }) {
  const [pending, setPending] = useState<string | null>(null);
  if (!features.google && !features.newprep) return null;
  const go = async (provider: string) => {
    setPending(provider);
    await authClient.signIn.social({ provider, callbackURL: next, errorCallbackURL: "/sign-in" });
  };
  return (
    <>
      <div className="space-y-2">
        {features.google && (
          <Button variant="secondary" className="w-full" disabled={!!pending} onClick={() => go("google")}>
            {pending === "google" ? <Spinner /> : <GoogleIcon />} Continue with Google
          </Button>
        )}
        {features.newprep && (
          <Button variant="secondary" className="w-full" disabled={!!pending} onClick={() => go("newprep")}>
            {pending === "newprep" && <Spinner />} Continue with NewPrep
          </Button>
        )}
      </div>
      <div className="my-5 flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
      </div>
    </>
  );
}

export function SignInForm({ features, next: rawNext, initialError }: { features: AuthFeatures; next?: string; initialError?: string }) {
  const next = safeNext(rawNext);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    const { error } = await authClient.signIn.email({
      email: String(form.get("email")),
      password: String(form.get("password")),
      rememberMe: true,
    });
    if (error) {
      setPending(false);
      setError(error.status === 403 ? "Please verify your email first — check your inbox." : error.message ?? "Couldn't sign you in.");
      return;
    }
    window.location.href = next;
  }

  return (
    <>
      <h1 className="text-xl font-bold text-ink">Welcome back</h1>
      <p className="mt-1 mb-6 text-sm text-muted">Sign in to get back to your desk.</p>
      <ProviderButtons features={features} next={next} />
      <form onSubmit={submit} className="space-y-4">
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div>
          <div className="flex items-baseline justify-between">
            <Label htmlFor="password">Password</Label>
            {features.passwordReset !== false && (
              <Link href="/forgot-password" className="text-xs font-semibold text-accent-strong hover:underline">
                Forgot?
              </Link>
            )}
          </div>
          <Input id="password" name="password" type="password" autoComplete="current-password" required minLength={8} />
        </div>
        <FieldError>{error}</FieldError>
        <Button type="submit" className="w-full" disabled={pending}>
          {pending && <Spinner />} Sign in
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        New to Roomora?{" "}
        <Link href={`/sign-up${rawNext ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-accent-strong hover:underline">
          Create an account
        </Link>
      </p>
    </>
  );
}

export function SignUpForm({ features, next: rawNext, requireVerification }: { features: AuthFeatures; next?: string; requireVerification: boolean }) {
  const next = safeNext(rawNext);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    const { error } = await authClient.signUp.email({
      name: String(form.get("name")).trim(),
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
      callbackURL: next,
    });
    if (error) {
      setPending(false);
      setError(error.message ?? "Couldn't create your account.");
      return;
    }
    if (requireVerification) {
      setSent(true);
      setPending(false);
      return;
    }
    window.location.href = next === "/dashboard" ? "/dashboard?welcome=1" : next;
  }

  if (sent) {
    return (
      <div className="text-center">
        <h1 className="text-xl font-bold text-ink">Check your inbox</h1>
        <p className="mt-2 text-sm text-muted">We sent you a link to confirm your email. Open it to finish setting up Roomora.</p>
      </div>
    );
  }

  return (
    <>
      <h1 className="text-xl font-bold text-ink">Make yourself at home</h1>
      <p className="mt-1 mb-6 text-sm text-muted">Create a free Roomora account.</p>
      <ProviderButtons features={features} next={next} />
      <form onSubmit={submit} className="space-y-4">
        <div>
          <Label htmlFor="name">Your name</Label>
          <Input id="name" name="name" autoComplete="nickname" required maxLength={40} />
          <FieldHint>Shown to people in your study rooms. Your email never is.</FieldHint>
        </div>
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div>
          <Label htmlFor="password">Password</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} />
          <FieldHint>At least 8 characters.</FieldHint>
        </div>
        <FieldError>{error}</FieldError>
        <Button type="submit" className="w-full" disabled={pending}>
          {pending && <Spinner />} Create account
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        Already have an account?{" "}
        <Link href={`/sign-in${rawNext ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-accent-strong hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}

export function PasswordResetUnavailable() {
  return (
    <div className="text-center">
      <h1 className="text-xl font-bold text-ink">Password reset isn&apos;t available yet</h1>
      <p className="mt-2 text-sm text-muted">
        This Roomora deployment can&apos;t send email yet, so reset links can&apos;t be delivered. If you&apos;re locked out, ask the person who runs this Roomora to help.
      </p>
      <Link href="/sign-in" className="mt-6 inline-block text-sm font-semibold text-accent-strong hover:underline">
        Back to sign in
      </Link>
    </div>
  );
}

export function ForgotPasswordForm() {
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    const form = new FormData(e.currentTarget);
    const { error } = await authClient.requestPasswordReset({ email: String(form.get("email")), redirectTo: "/reset-password" });
    setPending(false);
    if (error && error.status === 429) return setError("Too many requests. Please wait a few minutes.");
    // Same response whether or not the email exists, so accounts can't be enumerated.
    setDone(true);
  }

  if (done) {
    return (
      <div className="text-center">
        <h1 className="text-xl font-bold text-ink">Check your email</h1>
        <p className="mt-2 text-sm text-muted">If an account exists for that address, a reset link is on its way. It&apos;s valid for one hour.</p>
        <Link href="/sign-in" className="mt-6 inline-block text-sm font-semibold text-accent-strong hover:underline">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <>
      <h1 className="text-xl font-bold text-ink">Reset your password</h1>
      <p className="mt-1 mb-6 text-sm text-muted">We&apos;ll email you a link to choose a new one.</p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <FieldError>{error}</FieldError>
        <Button type="submit" className="w-full" disabled={pending}>
          {pending && <Spinner />} Send reset link
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        <Link href="/sign-in" className="font-semibold text-accent-strong hover:underline">
          Back to sign in
        </Link>
      </p>
    </>
  );
}

export function ResetPasswordForm({ token, invalid }: { token: string | null; invalid: boolean }) {
  const [error, setError] = useState<string | null>(invalid || !token ? "This reset link is invalid or has expired." : null);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!token) return;
    const form = new FormData(e.currentTarget);
    if (form.get("password") !== form.get("confirm")) return setError("Passwords don't match.");
    setPending(true);
    const { error } = await authClient.resetPassword({ newPassword: String(form.get("password")), token });
    setPending(false);
    if (error) return setError(error.message ?? "Couldn't reset your password.");
    window.location.href = "/sign-in?reset=1";
  }

  return (
    <>
      <h1 className="text-xl font-bold text-ink">Choose a new password</h1>
      <p className="mt-1 mb-6 text-sm text-muted">You&apos;ll be signed out on other devices.</p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <Label htmlFor="password">New password</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} disabled={!token || invalid} />
        </div>
        <div>
          <Label htmlFor="confirm">Confirm password</Label>
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={8} maxLength={128} disabled={!token || invalid} />
        </div>
        <FieldError>{error}</FieldError>
        <Button type="submit" className="w-full" disabled={pending || !token || invalid}>
          {pending && <Spinner />} Save password
        </Button>
      </form>
      {(invalid || !token) && (
        <p className="mt-6 text-center text-sm">
          <Link href="/forgot-password" className="font-semibold text-accent-strong hover:underline">
            Request a new link
          </Link>
        </p>
      )}
    </>
  );
}
