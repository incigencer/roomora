"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, Search, UserCheck, UserMinus, UserPlus, Users, X } from "lucide-react";
import {
  cancelFriendRequestAction,
  listFriendsAction,
  removeFriendAction,
  respondFriendRequestAction,
  searchUsersAction,
  sendFriendRequestAction,
} from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, Spinner } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { UserAvatar } from "@/components/user-avatar";
import { useSocialChanges } from "@/lib/realtime/client";
import type { PublicUser } from "@/lib/realtime/types";
import type { FriendEntry, ProfileCard, Relation } from "@/server/social";
import { cn } from "@/lib/utils";

type Lists = { friends: FriendEntry[]; incoming: FriendEntry[]; outgoing: FriendEntry[] };
export type FriendsTab = "friends" | "requests" | "add";

export function FriendsView({ initial, initialTab }: { initial: Lists; initialTab: FriendsTab }) {
  const [lists, setLists] = useState(initial);
  const [tab, setTab] = useState<FriendsTab>(initialTab);
  const reload = () => void listFriendsAction().then((r) => r.ok && setLists(r.data));
  useSocialChanges(reload);

  const tabs: { id: FriendsTab; label: string; badge?: number }[] = [
    { id: "friends", label: `My friends${lists.friends.length ? ` · ${lists.friends.length}` : ""}` },
    { id: "requests", label: "Requests", badge: lists.incoming.length },
    { id: "add", label: "Add friends" },
  ];

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Friends" className="flex gap-1 rounded-2xl border border-line bg-surface-2 p-1 sm:w-fit">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-semibold transition-colors sm:flex-none",
              tab === t.id ? "bg-surface text-ink shadow-soft-sm" : "text-muted hover:text-ink",
            )}
          >
            {t.label}
            {!!t.badge && <span className="grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">{t.badge > 9 ? "9+" : t.badge}</span>}
          </button>
        ))}
      </div>

      {tab === "friends" && (
        <Card>
          {lists.friends.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No friends yet"
              action={
                <Button variant="soft" onClick={() => setTab("add")}>
                  <UserPlus /> Find people
                </Button>
              }
            >
              Add friends by their username, then invite them straight into your study rooms.
            </EmptyState>
          ) : (
            <ul aria-label="My friends" className="divide-y divide-line">
              {lists.friends.map((f) => (
                <PersonRow key={f.id} person={f}>
                  <RemoveFriendButton person={f} onDone={reload} />
                </PersonRow>
              ))}
            </ul>
          )}
        </Card>
      )}

      {tab === "requests" && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <h2 className="px-5 pt-4 text-[13px] font-bold text-ink">Incoming</h2>
            {lists.incoming.length === 0 ? (
              <p className="px-5 pt-2 pb-5 text-[13px] text-muted">No requests right now.</p>
            ) : (
              <ul aria-label="Incoming requests" className="divide-y divide-line">
                {lists.incoming.map((f) => (
                  <PersonRow key={f.id} person={f}>
                    <RequestButtons friendshipId={f.friendshipId} name={f.displayName} onDone={reload} />
                  </PersonRow>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <h2 className="px-5 pt-4 text-[13px] font-bold text-ink">Sent</h2>
            {lists.outgoing.length === 0 ? (
              <p className="px-5 pt-2 pb-5 text-[13px] text-muted">You haven&apos;t sent any requests.</p>
            ) : (
              <ul aria-label="Sent requests" className="divide-y divide-line">
                {lists.outgoing.map((f) => (
                  <PersonRow key={f.id} person={f}>
                    <CancelRequestButton friendshipId={f.friendshipId} name={f.displayName} onDone={reload} />
                  </PersonRow>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === "add" && <AddFriends onChanged={reload} />}
    </div>
  );
}

function PersonRow({ person, children }: { person: PublicUser; children?: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 px-4 py-3 sm:px-5">
      <Link href={`/u/${person.username}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl hover:opacity-80">
        <UserAvatar name={person.displayName} color={person.avatarColor} image={person.image} size="md" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-ink">{person.displayName}</span>
          <span className="block truncate text-xs text-muted">@{person.username}</span>
        </span>
      </Link>
      <div className="flex shrink-0 items-center gap-1.5">{children}</div>
    </li>
  );
}

function AddFriends({ onChanged }: { onChanged: () => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<ProfileCard[] | null>(null);
  const [loading, setLoading] = useState(false);
  const query = q.trim().replace(/^@/, "");

  useEffect(() => {
    if (query.length < 2) return;
    let stale = false;
    const t = setTimeout(async () => {
      setLoading(true);
      const res = await searchUsersAction(query);
      if (stale) return;
      setLoading(false);
      setResults(res.ok ? res.data : []);
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query]);

  const shown = query.length < 2 ? null : results;
  return (
    <Card className="p-4 sm:p-5">
      <form role="search" onSubmit={(e) => e.preventDefault()} className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value.slice(0, 24))}
          placeholder="Search by username, e.g. @hazel"
          aria-label="Search by username"
          autoComplete="off"
          spellCheck={false}
          className="h-12 w-full rounded-2xl border border-line bg-surface pr-10 pl-11 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
        />
        {loading && <Spinner className="absolute top-1/2 right-4 -translate-y-1/2 text-muted" />}
      </form>
      {shown === null ? (
        <p className="mt-3 text-[13px] text-muted">Type at least two characters of a username. Your friends can find theirs in Settings.</p>
      ) : shown.length === 0 ? (
        <p className="mt-4 text-center text-[13px] text-muted">{loading ? "Searching…" : "No one with that username."}</p>
      ) : (
        <ul aria-label="Search results" className="mt-2 -mx-4 divide-y divide-line sm:-mx-5">
          {shown.map((p) => (
            <PersonRow key={p.id} person={p}>
              <FriendButton
                person={p}
                onChange={(relation, friendshipId) => {
                  setResults((rs) => rs?.map((r) => (r.id === p.id ? { ...r, relation, friendshipId } : r)) ?? null);
                  onChanged();
                }}
              />
            </PersonRow>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The one relationship action that fits: add, cancel, accept/decline, or (already) friends. */
export function FriendButton({
  person,
  onChange,
}: {
  person: Pick<ProfileCard, "id" | "displayName" | "relation" | "friendshipId">;
  onChange?: (relation: Relation, friendshipId: string | null) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const done = (relation: Relation, id: string | null) => {
    onChange?.(relation, id);
    router.refresh();
  };

  if (person.relation === "self") return null;
  if (person.relation === "friends")
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg bg-sage px-2.5 py-1.5 text-xs font-semibold text-sage-strong">
        <UserCheck className="size-3.5" /> Friends
      </span>
    );
  if (person.relation === "incoming")
    return <RequestButtons friendshipId={person.friendshipId!} name={person.displayName} onDone={(accepted) => done(accepted ? "friends" : "none", accepted ? person.friendshipId : null)} />;
  if (person.relation === "outgoing")
    return <CancelRequestButton friendshipId={person.friendshipId!} name={person.displayName} label="Requested" onDone={() => done("none", null)} />;
  return (
    <Button
      size="sm"
      variant="soft"
      disabled={pending}
      aria-label={`Add ${person.displayName} as a friend`}
      onClick={async () => {
        setPending(true);
        const res = await sendFriendRequestAction(person.id);
        setPending(false);
        if (!res.ok) return toast(res.error, "error");
        toast(res.data.status === "accepted" ? `You and ${person.displayName} are now friends.` : "Friend request sent.", "success");
        done(res.data.status === "accepted" ? "friends" : "outgoing", res.data.friendshipId);
      }}
    >
      {pending ? <Spinner /> : <UserPlus />} Add friend
    </Button>
  );
}

function RequestButtons({ friendshipId, name, onDone }: { friendshipId: string; name: string; onDone: (accepted: boolean) => void }) {
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const respond = async (accept: boolean) => {
    setPending(true);
    const res = await respondFriendRequestAction(friendshipId, accept);
    setPending(false);
    if (!res.ok) return toast(res.error, "error");
    if (accept) toast(`You and ${name} are now friends.`, "success");
    onDone(accept);
  };
  return (
    <>
      <Button size="sm" disabled={pending} onClick={() => respond(true)} aria-label={`Accept friend request from ${name}`}>
        <Check /> Accept
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => respond(false)} aria-label={`Decline friend request from ${name}`}>
        <X /> <span className="hidden sm:inline">Decline</span>
      </Button>
    </>
  );
}

function CancelRequestButton({ friendshipId, name, label = "Cancel", onDone }: { friendshipId: string; name: string; label?: string; onDone: () => void }) {
  const toast = useToast();
  const [pending, setPending] = useState(false);
  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={pending}
      title="Cancel request"
      aria-label={`Cancel friend request to ${name}`}
      onClick={async () => {
        setPending(true);
        const res = await cancelFriendRequestAction(friendshipId);
        setPending(false);
        if (!res.ok) return toast(res.error, "error");
        onDone();
      }}
    >
      <X /> {label}
    </Button>
  );
}

export function RemoveFriendButton({ person, onDone }: { person: FriendEntry; onDone?: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  if (!confirm)
    return (
      <Button size="sm" variant="ghost" onClick={() => setConfirm(true)} aria-label={`Remove ${person.displayName} from friends`}>
        <UserMinus /> <span className="hidden sm:inline">Remove</span>
      </Button>
    );
  return (
    <>
      <Button
        size="sm"
        variant="danger"
        onClick={async () => {
          const res = await removeFriendAction(person.friendshipId);
          if (!res.ok) return toast(res.error, "error");
          toast(`${person.displayName} was removed from your friends.`, "success");
          onDone?.();
          router.refresh();
        }}
      >
        Remove
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
        Keep
      </Button>
    </>
  );
}
