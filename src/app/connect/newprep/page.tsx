import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NewPrepHandoff } from "@/components/newprep-handoff";
import { safeNextServer } from "@/lib/safe-next";
import { env } from "@/server/env";
import { getViewer } from "@/server/session";

export const metadata: Metadata = { title: "Connecting to Roomora", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * Entry point for the NewPrep "Study Rooms" button.
 * NewPrep links here (never with a user id); identity is established by a standard
 * OIDC authorization-code + PKCE flow against NewPrep's identity provider.
 */
export default async function NewPrepEntry({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  const { returnTo } = await searchParams;
  const next = safeNextServer(returnTo);
  if (!env.newprep) {
    return (
      <div className="grid min-h-dvh place-items-center px-4 text-center">
        <div className="max-w-md">
          <h1 className="text-xl font-bold text-ink">NewPrep sign-in isn&apos;t configured</h1>
          <p className="mt-2 text-sm text-muted">This Roomora deployment hasn&apos;t been connected to NewPrep yet. You can still create a Roomora account directly.</p>
          <a href="/sign-up" className="mt-5 inline-block text-sm font-semibold text-accent-strong hover:underline">
            Create a Roomora account
          </a>
        </div>
      </div>
    );
  }
  const viewer = await getViewer();
  if (viewer) redirect(next);
  return <NewPrepHandoff next={next} />;
}
