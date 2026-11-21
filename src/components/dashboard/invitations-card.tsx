"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DoorOpen, Mail, UserPlus } from "lucide-react";
import { listIncomingInvitationsAction, respondRoomInvitationAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { UserAvatar } from "@/components/user-avatar";
import { useSocialChanges } from "@/lib/realtime/client";
import { subjectLabel } from "@/lib/rooms";
import type { IncomingInvitation } from "@/server/social";
import { relativeTime } from "@/lib/utils";

/** Room invitations and pending friend requests waiting for the viewer, on the dashboard. */
export function InvitationsCard(initial: { invitations: IncomingInvitation[]; friendRequests: number }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [{ invitations, friendRequests }, setData] = useState(initial);
  const reload = () => void listIncomingInvitationsAction().then((r) => r.ok && setData(r.data));
  useSocialChanges(reload);

  if (invitations.length === 0 && friendRequests === 0) return null;

  async function respond(id: string, accept: boolean) {
    setBusy(id);
    const res = await respondRoomInvitationAction(id, accept);
    setBusy(null);
    if (!res.ok) {
      toast(res.error, "error");
      return reload();
    }
    if (accept && res.data) router.push(`/r/${res.data.roomId}`);
    else reload();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <span className="flex items-center gap-2">
            <Mail className="size-4 text-accent" /> Invitations
          </span>
        </CardTitle>
      </CardHeader>
      <ul aria-label="Room invitations" className="space-y-1 px-3 pb-3">
        {invitations.map((inv) => (
          <li key={inv.id} data-room-theme={inv.room.theme} className="flex flex-col gap-3 rounded-2xl bg-surface-2 px-3 py-3 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <UserAvatar name={inv.inviter.displayName} color={inv.inviter.avatarColor} image={inv.inviter.image} size="md" />
              <div className="min-w-0">
                <p className="text-[13px] text-ink-soft">
                  <b className="font-semibold text-ink">{inv.inviter.displayName}</b> invited you to <b className="font-semibold text-ink">{inv.room.name}</b>
                </p>
                <p className="text-xs text-muted">
                  {subjectLabel(inv.room.subject)} · {relativeTime(inv.createdAt)}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 gap-1.5">
              <Button size="sm" disabled={busy === inv.id} onClick={() => respond(inv.id, true)} aria-label={`Accept invitation to ${inv.room.name}`}>
                <DoorOpen /> Join
              </Button>
              <Button size="sm" variant="ghost" disabled={busy === inv.id} onClick={() => respond(inv.id, false)} aria-label={`Decline invitation to ${inv.room.name}`}>
                Decline
              </Button>
            </div>
          </li>
        ))}
        {friendRequests > 0 && (
          <li>
            <Link href="/friends?tab=requests" className="flex items-center gap-3 rounded-2xl px-3 py-2.5 text-[13px] font-semibold text-accent-strong hover:bg-surface-2">
              <UserPlus className="size-4" /> {friendRequests} friend request{friendRequests === 1 ? "" : "s"} waiting
            </Link>
          </li>
        )}
      </ul>
    </Card>
  );
}
