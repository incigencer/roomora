import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DoorOpen, Link2Off } from "lucide-react";
import { Logo } from "@/components/logo";
import { buttonClass } from "@/components/ui/button";
import { getDb } from "@/server/db";
import { getMembership, joinRoom, resolveInvite } from "@/server/rooms";
import { getViewer } from "@/server/session";
import { subjectLabel } from "@/lib/rooms";

export const metadata: Metadata = { title: "Room invitation", robots: { index: false } };
export const dynamic = "force-dynamic";

async function acceptInvite(token: string) {
  "use server";
  const viewer = await getViewer();
  if (!viewer) redirect(`/sign-in?next=${encodeURIComponent(`/invite/${token}`)}`);
  const db = await getDb();
  const resolved = await resolveInvite(db, token);
  if (!resolved) redirect(`/invite/${token}`);
  await joinRoom(db, resolved.room.id, viewer.id, { inviteToken: token });
  redirect(`/r/${resolved.room.id}`);
}

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  const [resolved, viewer] = await Promise.all([resolveInvite(db, token), getViewer()]);

  if (resolved && viewer && (await getMembership(db, resolved.room.id, viewer.id))) redirect(`/r/${resolved.room.id}`);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <Link href="/" className="mb-8 rounded-lg" aria-label="Roomora home">
        <Logo />
      </Link>
      <div className="w-full max-w-[420px] animate-fade-in rounded-3xl border border-line bg-surface p-7 text-center shadow-soft">
        {!resolved ? (
          <>
            <div className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl bg-pink text-pink-strong">
              <Link2Off className="size-5" />
            </div>
            <h1 className="text-xl font-bold text-ink">This invitation isn&apos;t valid</h1>
            <p className="mt-2 text-sm text-muted">The link may have expired, reached its limit, or been revoked. Ask the person who shared it for a new one.</p>
            <Link href={viewer ? "/dashboard" : "/"} className={buttonClass("secondary", "md", "mt-6")}>
              {viewer ? "Go to dashboard" : "Go to Roomora"}
            </Link>
          </>
        ) : (
          <div data-room-theme={resolved.room.theme}>
            <span className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-accent-soft font-display text-2xl font-semibold text-accent-strong">
              {resolved.room.name.trim()[0]?.toUpperCase()}
            </span>
            <p className="text-sm font-semibold text-accent-strong">You&apos;re invited to study in</p>
            <h1 className="mt-1 text-2xl font-bold text-ink">{resolved.room.name}</h1>
            <p className="mt-1 text-sm text-muted">{subjectLabel(resolved.room.subject)}</p>
            {resolved.room.description && <p className="mt-3 text-sm text-ink-soft">{resolved.room.description}</p>}
            {viewer ? (
              <form action={acceptInvite.bind(null, token)} className="mt-6">
                <button type="submit" className={buttonClass("primary", "lg", "w-full")}>
                  <DoorOpen /> Join room
                </button>
              </form>
            ) : (
              <div className="mt-6 space-y-2">
                <Link href={`/sign-up?next=${encodeURIComponent(`/invite/${token}`)}`} className={buttonClass("primary", "lg", "w-full")}>
                  Create an account to join
                </Link>
                <Link href={`/sign-in?next=${encodeURIComponent(`/invite/${token}`)}`} className={buttonClass("ghost", "md", "w-full")}>
                  I already have an account
                </Link>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
