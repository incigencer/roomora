import type { Metadata } from "next";
import { ForgotPasswordForm, PasswordResetUnavailable } from "@/components/auth-forms";
import { PUBLIC_FEATURES } from "@/server/env";

export const metadata: Metadata = { title: "Reset password" };

export default function ForgotPasswordPage() {
  return PUBLIC_FEATURES().passwordReset ? <ForgotPasswordForm /> : <PasswordResetUnavailable />;
}
