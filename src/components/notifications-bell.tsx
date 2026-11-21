"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Popover as P } from "radix-ui";
import { Bell, Check, DoorOpen, UserCheck, UserPlus, X } from "lucide-react";
import { listNotificationsAction, markNotificationsReadAction, respondFriendRequestAction, respondRoomInvitationAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { UserAvatar } from "@/components/user-avatar";
import { useSocialChanges } from "@/lib/realtime/client";
import type { NotificationDTO } from "@/server/social";
import { cn, relativeTime } from "@/lib/utils";

const INVITE_STATUS: Record<string, string> = {
  accepted: "You joined",
  declined: "Declined",
  revoked: "Invitation withdrawn",
  expired: "Invitation expired",
  closed: "Room was closed",
};

/**
 * The bell in the top bars. Notifications live in Postgres, so anything that arrived while the
 * viewer was offline shows up on the next load; the socket only says "something changed".
 */
export function NotificationsBell() {
  const [items, setItems] = useState<NotificationDTO[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    const res = await listNotificationsAction();
    if (!res.ok) return;
    setItems(res.data.items);
    setUnread(res.data.unread);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetches from the server on mount; state is set after the response
    void load();
  }, [load]);
  useSocialChanges(load);

  const markRead = async (ids?: string[]) => {
    setItems((xs) => xs.map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n)));
    setUnread((u) => (ids ? Math.max(0, u - items.filter((n) => ids.includes(n.id) && !n.read).length) : 0));
    await markNotificationsReadAction(ids);
  };

  return (
    <P.Root open={open} onOpenChange={setOpen}>
      <P.Trigger
        className="relative grid size-9 shrink-0 place-items-center rounded-xl text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink data-[state=open]:bg-surface-2"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
      >
        <Bell className="size-[18px]" />
        {unread > 0 && (
          <span aria-hidden className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] leading-none font-bold text-white ring-2 ring-bg">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </P.Trigger>
      <P.Portal>
        <P.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label="Notifications"
          className="z-50 flex max-h-[min(32rem,calc(100dvh-6rem))] w-[min(23rem,calc(100vw-1.5rem))] flex-col rounded-2xl border border-line bg-surface shadow-soft-lg data-[state=open]:animate-pop"
        >
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-sm font-bold text-ink">Notifications</p>
            {unread > 0 && (
              <button onClick={() => void markRead()} className="text-xs font-semibold text-accent-strong hover:underline">
                Mark all as read
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="px-4 py-10 text-center text-[13px] text-muted">You&apos;re all caught up.</p>
          ) : (
            <ul className="scrollbar-soft min-h-0 flex-1 divide-y divide-line overflow-y-auto">
              {items.map((n) => (
                <NotificationItem key={n.id} n={n} onRead={() => !n.read && void markRead([n.id])} onClose={() => setOpen(false)} onChanged={load} />
              ))}
            </ul>
          )}
          <Link href="/friends" onClick={() => setOpen(false)} className="border-t border-line px-4 py-2.5 text-center text-xs font-semibold text-accent-strong hover:bg-surface-2">
            Manage friends
          </Link>
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}

function NotificationItem({ n, onRead, onClose, onChanged }: { n: NotificationDTO; onRead: () => void; onClose: () => void; onChanged: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const name = n.actor?.displayName ?? "Someone";

  async function friend(accept: boolean) {
    if (!n.friendshipId) return;
    setPending(true);
    const res = await respondFriendRequestAction(n.friendshipId, accept);
    setPending(false);
    if (!res.ok) toast(res.error, "error");
    else if (accept) toast(`You and ${name} are now friends.`, "success");
    onChanged();
    router.refresh();
  }

  async function invite(accept: boolean) {
    if (!n.invitation) return;
    setPending(true);
    const res = await respondRoomInvitationAction(n.invitation.id, accept);
    setPending(false);
    onChanged();
    if (!res.ok) return toast(res.error, "error");
    if (accept && res.data) {
      onClose();
      router.push(`/r/${res.data.roomId}`);
    } else router.refresh();
  }

  let text: React.ReactNode;
  let actions: React.ReactNode = null;
  if (n.type === "friend_request") {
    text = (
      <>
        <b className="font-semibold text-ink">{name}</b> sent you a friend request
      </>
    );
    actions = n.pending ? (
      <>
        <Button size="sm" disabled={pending} onClick={() => friend(true)}>
          <Check /> Accept
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => friend(false)}>
          <X /> Decline
        </Button>
      </>
    ) : (
      <span className="text-xs font-medium text-sage-strong">You&apos;re friends now</span>
    );
  } else if (n.type === "friend_accepted") {
    text = (
      <>
        <b className="font-semibold text-ink">{name}</b> accepted your friend request
      </>
    );
  } else {
    const inv = n.invitation;
    text = (
      <>
        <b className="font-semibold text-ink">{name}</b> invited you to study in <b className="font-semibold text-ink">{inv?.roomName ?? "a room"}</b>
      </>
    );
    if (inv?.status === "pending")
      actions = (
        <>
          <Button size="sm" disabled={pending} onClick={() => invite(true)}>
            <DoorOpen /> Join room
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => invite(false)}>
            Decline
          </Button>
        </>
      );
    else if (inv?.status === "accepted")
      actions = (
        <Link href={`/r/${inv.roomId}`} onClick={onClose} className="text-xs font-semibold text-accent-strong hover:underline">
          Open room
        </Link>
      );
    else if (inv) actions = <span className="text-xs font-medium text-muted">{INVITE_STATUS[inv.status]}</span>;
  }

  const Icon = n.type === "friend_request" ? UserPlus : n.type === "friend_accepted" ? UserCheck : DoorOpen;
  return (
    <li className={cn("flex gap-3 px-4 py-3", !n.read && "bg-accent-soft/40")} onClick={onRead} onFocusCapture={onRead}>
      <span className="relative shrink-0">
        {n.actor ? <UserAvatar name={n.actor.displayName} color={n.actor.avatarColor} image={n.actor.image} size="sm" /> : <Icon className="size-8 text-muted" />}
        <span className="absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full bg-surface text-accent ring-1 ring-line">
          <Icon className="size-2.5" />
        </span>
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] leading-snug text-ink-soft">{text}</p>
        <p className="mt-0.5 text-[11px] text-muted">{relativeTime(n.createdAt)}</p>
        {actions && <div className="mt-2 flex flex-wrap items-center gap-1.5">{actions}</div>}
      </div>
      {!n.read && <span aria-label="Unread" className="mt-1.5 size-2 shrink-0 rounded-full bg-accent" />}
    </li>
  );
}
