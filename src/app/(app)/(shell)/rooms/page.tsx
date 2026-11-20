import type { Metadata } from "next";
import Link from "next/link";
import { Compass, Plus, Search } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { RoomCard } from "@/components/rooms/room-card";
import { CreateRoomDialog } from "@/components/rooms/room-dialogs";
import { getDb } from "@/server/db";
import { listPublicRooms } from "@/server/rooms";
import { getHub } from "@/server/realtime";
import { requireViewer } from "@/server/session";
import { SUBJECTS } from "@/lib/rooms";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Explore rooms" };

export default async function ExplorePage({ searchParams }: { searchParams: Promise<{ q?: string; subject?: string }> }) {
  await requireViewer("/rooms");
  const { q = "", subject = "" } = await searchParams;
  const rows = await listPublicRooms(await getDb(), { search: q, subject });
  const hub = getHub();
  const online = hub?.onlineCounts(rows.map((r) => r.room.id)) ?? {};
  // Rooms with people studying right now come first.
  const rooms = rows
    .map(({ room, memberCount }) => ({ ...room, online: online[room.id] ?? 0, members: memberCount, present: hub?.presentUsers(room.id) ?? [] }))
    .sort((a, b) => b.online - a.online);
  const href = (s: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (s) p.set("subject", s);
    const str = p.toString();
    return `/rooms${str ? `?${str}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">Explore rooms</h1>
          <p className="mt-1 text-[15px] text-ink-soft">Find a public room and study alongside other students.</p>
        </div>
        <CreateRoomDialog
          trigger={
            <button className={buttonClass("primary")}>
              <Plus /> Create room
            </button>
          }
        />
      </div>

      <form action="/rooms" className="relative" role="search">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted" />
        <input
          name="q"
          defaultValue={q}
          placeholder="Search rooms by name…"
          aria-label="Search rooms"
          className="h-12 w-full rounded-2xl border border-line bg-surface pr-4 pl-11 text-sm text-ink shadow-soft-sm placeholder:text-muted focus:border-accent focus:outline-none"
        />
        {subject && <input type="hidden" name="subject" value={subject} />}
      </form>

      <nav aria-label="Filter by subject" className="scrollbar-soft -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {[{ id: "", label: "All" }, ...SUBJECTS].map((s) => (
          <Link
            key={s.id || "all"}
            href={href(s.id)}
            aria-current={subject === s.id ? "true" : undefined}
            className={cn(
              "shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors",
              subject === s.id ? "border-accent bg-accent-soft text-accent-strong" : "border-line bg-surface text-ink-soft hover:border-line-strong",
            )}
          >
            {s.label}
          </Link>
        ))}
      </nav>

      {rooms.length === 0 ? (
        <Card>
          <EmptyState
            icon={Compass}
            title={q || subject ? "No rooms match that" : "No public rooms yet"}
            action={
              <CreateRoomDialog
                trigger={
                  <button className={buttonClass("soft")}>
                    <Plus /> Start the first one
                  </button>
                }
              />
            }
          >
            {q || subject ? "Try a different search or subject — or open a room of your own." : "Be the first: create a public room and others can find it here."}
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rooms.map((r) => (
            <RoomCard key={r.id} room={r} />
          ))}
        </div>
      )}
    </div>
  );
}
