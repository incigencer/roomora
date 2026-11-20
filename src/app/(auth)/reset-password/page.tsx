import type { Metadata } from "next";
import { PasswordResetUnavailable, ResetPasswordForm } from "@/components/auth-forms";
import { PUBLIC_FEATURES } from "@/server/env";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  if (!PUBLIC_FEATURES().passwordReset) return <PasswordResetUnavailable />;
  const sp = await searchParams;
  return <ResetPasswordForm token={sp.token ?? null} invalid={Boolean(sp.error)} />;
}
