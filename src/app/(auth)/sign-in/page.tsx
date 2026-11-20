import type { Metadata } from "next";
import { SignInForm } from "@/components/auth-forms";
import { PUBLIC_FEATURES } from "@/server/env";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string | string[]; reset?: string }> }) {
  const sp = await searchParams;
  const f = PUBLIC_FEATURES();
  const code = Array.isArray(sp.error) ? sp.error.at(-1) : sp.error;
  const error =
    code === "account_not_linked"
      ? "An account with this email already exists. Sign in with your password first, then connect this sign-in method from Settings."
      : code
        ? "That sign-in didn't work. Please try again."
        : undefined;
  return (
    <>
      {sp.reset && <p className="mb-4 rounded-xl bg-sage px-3 py-2 text-[13px] font-medium text-sage-strong">Password updated — sign in with your new password.</p>}
      <SignInForm features={{ google: f.google, newprep: f.newprep, passwordReset: f.passwordReset }} next={sp.next} initialError={error} />
    </>
  );
}
