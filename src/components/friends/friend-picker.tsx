"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Check, Send, Users } from "lucide-react";
import { inviteFriendsAction, listInvitableFriendsAction, revokeRoomInvitationAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingState, Spinner } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { UserAvatar } from "@/components/user-avatar";
import { useSocialChanges } from "@/lib/realtime/client";
import type { FriendEntry, InvitableStatus } from "@/server/social";
import { cn } from "@/lib/utils";

type Invitable = FriendEntry & { status: InvitableStatus; invitationId: string | null };

const STATUS_LABEL: Record<InvitableStatus, string> = {
  available: "",
  member: "In this room",
  invited: "Invited",
  unavailable: "Can't be invited",
};

/**
 * Pick friends and send them in-app invitations to a room. Used right after creating a room
 * and from the room's Invite dialog. Friends already in the room or already invited are shown
 * but can't be selected; a pending invitation can be withdrawn.
 */
export function FriendPicker({ roomId, onSent, compact }: { roomId: string; onSent?: (count: number) => void; compact?: boolean }) {
  const [friends, setFriends] = useState<Invitable[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const toast = useToast();

  const load = useCallback(async () => {
    const res = await listInvitableFriendsAction(roomId);
    if (!res.ok) return setError(res.error);
    setFriends(res.data);
    // Drop selections that are no longer possible (e.g. accepted meanwhile).
    setSelected((s) => new Set([...s].filter((id) => res.data.some((f) => f.id === id && f.status === "available"))));
  }, [roomId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetches from the server on mount; state is set after the response
    void load();
  }, [load]);
  useSocialChanges(load);

  if (error) return <p className="rounded-xl bg-surface-2 px-3 py-3 text-[13px] text-muted">{error}</p>;
  if (!friends) return <LoadingState label="Loading friends…" className="py-6" />;
  if (friends.length === 0)
    return (
      <EmptyState
        icon={Users}
        title="No friends to invite yet"
        className="py-6"
        action={
          <Link href="/friends?tab=add" className="text-[13px] font-semibold text-accent-strong hover:underline">
            Find friends by username
          </Link>
        }
      >
        Once you add friends on Roomora you can invite them here with one click.
      </EmptyState>
    );

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function send() {
    if (selected.size === 0) return;
    setSending(true);
    const res = await inviteFriendsAction(roomId, [...selected]);
    setSending(false);
    if (!res.ok) return toast(res.error, "error");
    const { invited, skipped } = res.data;
    toast(invited ? `Sent ${invited} invitation${invited === 1 ? "" : "s"}.${skipped ? ` ${skipped} couldn't be invited.` : ""}` : "No one could be invited.", invited ? "success" : "error");
    setSelected(new Set());
    await load();
    onSent?.(invited);
  }

  return (
    <div className="space-y-3">
      <ul aria-label="Friends to invite" className={cn("scrollbar-soft divide-y divide-line overflow-y-auto rounded-2xl border border-line", compact ? "max-h-56" : "max-h-72")}>
        {friends.map((f) => {
          const available = f.status === "available";
          const checked = selected.has(f.id);
          return (
            <li key={f.id}>
              <label className={cn("flex items-center gap-3 px-3.5 py-2.5", available ? "cursor-pointer hover:bg-surface-2" : "opacity-80")}>
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-[var(--color-accent)]"
                  checked={checked}
                  disabled={!available}
                  onChange={() => toggle(f.id)}
                  aria-label={`Invite ${f.displayName}`}
                />
                <UserAvatar name={f.displayName} color={f.avatarColor} image={f.image} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-ink">{f.displayName}</span>
                  <span className="block truncate text-xs text-muted">@{f.username}</span>
                </span>
                {!available && (
                  <span className={cn("shrink-0 text-xs font-medium", f.status === "invited" ? "text-accent-strong" : "text-muted")}>
                    {f.status === "invited" && <Check className="mr-0.5 inline size-3" />}
                    {STATUS_LABEL[f.status]}
                  </span>
                )}
                {f.status === "invited" && f.invitationId && (
                  <button
                    type="button"
                    className="shrink-0 rounded-lg px-1.5 py-1 text-xs font-semibold text-muted hover:bg-surface-3 hover:text-ink"
                    aria-label={`Withdraw invitation for ${f.displayName}`}
                    onClick={async (e) => {
                      e.preventDefault();
                      const res = await revokeRoomInvitationAction(f.invitationId!);
                      if (!res.ok) return toast(res.error, "error");
                      await load();
                    }}
                  >
                    Withdraw
                  </button>
                )}
              </label>
            </li>
          );
        })}
      </ul>
      <Button className="w-full" onClick={send} disabled={selected.size === 0 || sending}>
        {sending ? <Spinner /> : <Send />} {selected.size > 1 ? `Send ${selected.size} invitations` : "Send invitation"}
      </Button>
    </div>
  );
}
