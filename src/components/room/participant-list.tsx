"use client";

import { useState } from "react";
import { Ban, Check, ChevronDown, Crown, MicOff, MoreHorizontal, Shield, ShieldOff, UserMinus, Volume2 } from "lucide-react";
import { kickMemberAction, muteMemberAction, setMemberRoleAction } from "@/app/actions";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { useToast } from "@/components/ui/toast";
import { STATUS_LABEL, UserAvatar } from "@/components/user-avatar";
import { useRealtime, useTicker } from "@/lib/realtime/client";
import type { PresenceEntry, RoomRole } from "@/lib/realtime/types";
import { formatClock } from "@/lib/timer/engine";
import { cn } from "@/lib/utils";

const ORDER = { focusing: 0, break: 1, idle: 2, away: 3 } as const;

export function ParticipantList({
  roomId,
  viewerId,
  viewerRole,
  presence,
}: {
  roomId: string;
  viewerId: string;
  viewerRole: RoomRole | null;
  presence: PresenceEntry[];
}) {
  const sorted = [...presence].sort((a, b) => (a.id === viewerId ? -1 : b.id === viewerId ? 1 : ORDER[a.status] - ORDER[b.status] || a.displayName.localeCompare(b.displayName)));
  const anyRunning = presence.some((p) => p.personal?.endsAt);
  useTicker(anyRunning, 1000);
  const focusing = presence.filter((p) => p.status === "focusing").length;

  return (
    <section aria-labelledby="people-title">
      <div className="flex items-center justify-between px-4 pt-3 pb-1">
        <h2 id="people-title" className="text-[13px] font-bold text-ink-soft">
          In the room · {presence.length}
        </h2>
        {focusing > 0 && <span className="text-xs font-semibold text-sage-strong">{focusing} focusing</span>}
      </div>
      <ul className="px-2 pb-2">
        {sorted.map((p) => (
          <Participant key={p.id} roomId={roomId} entry={p} isSelf={p.id === viewerId} viewerRole={viewerRole} />
        ))}
      </ul>
    </section>
  );
}

function Participant({ roomId, entry: p, isSelf, viewerRole }: { roomId: string; entry: PresenceEntry; isSelf: boolean; viewerRole: RoomRole | null }) {
  const { serverNow } = useRealtime();
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const canModerate = !isSelf && p.role !== "owner" && (viewerRole === "owner" || (viewerRole === "moderator" && p.role === "member"));

  const personalText = (() => {
    if (!p.personal) return null;
    const label = p.personal.phase === "focus" ? "focus" : "break";
    if (p.personal.status === "paused") return `Personal ${label} paused`;
    if (p.personal.status === "running" && p.personal.endsAt) return `${formatClock(p.personal.endsAt - serverNow())} personal ${label}`;
    if (p.personal.status === "running") return "Personal stopwatch";
    return null;
  })();

  const act = async (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    const res = await fn();
    toast(res.ok ? done : (res.error ?? "Something went wrong."), res.ok ? "success" : "error");
  };

  return (
    <li className="group rounded-xl px-2 py-2 hover:bg-surface-2">
      <div className="flex items-center gap-2.5">
        <UserAvatar name={p.displayName} color={p.avatarColor} image={p.image} size="sm" status={p.status} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 truncate text-[13px] font-semibold text-ink">
            <span className="truncate">{p.displayName}</span>
            {isSelf && <span className="font-medium text-muted">(you)</span>}
            {p.role === "owner" && <Crown aria-label="Host" className="size-3 shrink-0 text-butter-strong" />}
            {p.role === "moderator" && <Shield aria-label="Moderator" className="size-3 shrink-0 text-sky-strong" />}
          </p>
          <p className={cn("truncate text-xs", p.status === "focusing" ? "text-sage-strong" : p.status === "break" ? "text-peach-strong" : "text-muted")}>
            {personalText ?? STATUS_LABEL[p.status]}
          </p>
        </div>
        {p.tasks && p.tasks.length > 0 && (
          <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`Show ${p.displayName}'s tasks`} className="grid size-7 place-items-center rounded-lg text-muted hover:bg-surface-3">
            <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
          </button>
        )}
        {canModerate && (
          <Menu>
            <MenuTrigger asChild>
              <button className="grid size-7 place-items-center rounded-lg text-muted opacity-0 group-hover:opacity-100 hover:bg-surface-3 focus-visible:opacity-100 data-[state=open]:opacity-100" aria-label={`Moderate ${p.displayName}`}>
                <MoreHorizontal className="size-4" />
              </button>
            </MenuTrigger>
            <MenuContent>
              <MenuLabel>{p.displayName}</MenuLabel>
              <MenuItem onSelect={() => act(() => muteMemberAction(roomId, p.id, 15), "Muted for 15 minutes.")}>
                <MicOff /> Mute 15 min
              </MenuItem>
              <MenuItem onSelect={() => act(() => muteMemberAction(roomId, p.id, 60), "Muted for 1 hour.")}>
                <MicOff /> Mute 1 hour
              </MenuItem>
              <MenuItem onSelect={() => act(() => muteMemberAction(roomId, p.id, null), "Unmuted.")}>
                <Volume2 /> Unmute
              </MenuItem>
              {viewerRole === "owner" && (
                <>
                  <MenuSeparator />
                  {p.role === "moderator" ? (
                    <MenuItem onSelect={() => act(() => setMemberRoleAction(roomId, p.id, "member"), "Moderator role removed.")}>
                      <ShieldOff /> Remove moderator
                    </MenuItem>
                  ) : (
                    <MenuItem onSelect={() => act(() => setMemberRoleAction(roomId, p.id, "moderator"), `${p.displayName} is now a moderator.`)}>
                      <Shield /> Make moderator
                    </MenuItem>
                  )}
                </>
              )}
              <MenuSeparator />
              <MenuItem danger onSelect={() => act(() => kickMemberAction(roomId, p.id, false), `${p.displayName} was removed.`)}>
                <UserMinus /> Remove from room
              </MenuItem>
              <MenuItem danger onSelect={() => act(() => kickMemberAction(roomId, p.id, true), `${p.displayName} was banned.`)}>
                <Ban /> Ban from room
              </MenuItem>
            </MenuContent>
          </Menu>
        )}
      </div>
      {p.progress && p.progress.total > 0 && (
        <div className="mt-1.5 ml-[42px] flex items-center gap-2">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-label={`${p.displayName}'s task progress`} aria-valuenow={p.progress.done} aria-valuemax={p.progress.total}>
            <div className="h-full rounded-full bg-sage-strong transition-[width] duration-500" style={{ width: `${(p.progress.done / p.progress.total) * 100}%` }} />
          </div>
          <span className="text-[11px] font-semibold text-muted tabular">
            {p.progress.done}/{p.progress.total}
          </span>
        </div>
      )}
      {open && p.tasks && (
        <ul className="mt-2 ml-[42px] space-y-1">
          {p.tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-1.5 text-xs text-ink-soft">
              <span className={cn("grid size-3.5 shrink-0 place-items-center rounded border", t.done ? "border-sage-strong bg-sage-strong text-white" : "border-line-strong")}>
                {t.done && <Check className="size-2.5" strokeWidth={3} />}
              </span>
              <span className={cn("truncate", t.done && "text-muted line-through")}>{t.title}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
