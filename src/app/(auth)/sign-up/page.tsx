import type { Metadata } from "next";
import { SignUpForm } from "@/components/auth-forms";
import { env, PUBLIC_FEATURES } from "@/server/env";

export const metadata: Metadata = { title: "Create an account" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  const f = PUBLIC_FEATURES();
  return <SignUpForm features={{ google: f.google, newprep: f.newprep }} next={sp.next} requireVerification={env.requireEmailVerification} />;
}
