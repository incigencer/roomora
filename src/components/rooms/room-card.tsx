import Link from "next/link";
import { Globe, Link2, Lock, Users } from "lucide-react";
import { Badge } from "@/components/ui/card";
import { UserAvatar } from "@/components/user-avatar";
import { subjectLabel } from "@/lib/rooms";
import type { PublicUser } from "@/lib/realtime/types";
import { cn } from "@/lib/utils";

export interface RoomCardData {
  id: string;
  name: string;
  description: string | null;
  subject: string;
  visibility: "public" | "unlisted" | "private";
  theme: string;
  online: number;
  members?: number;
  present?: PublicUser[];
  role?: string | null;
}

const VIS_ICON = { public: Globe, unlisted: Link2, private: Lock };

export function RoomCard({ room, className }: { room: RoomCardData; className?: string }) {
  const VisIcon = VIS_ICON[room.visibility];
  return (
    <Link
      href={`/r/${room.id}`}
      data-room-theme={room.theme}
      className={cn(
        "group flex flex-col rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-soft-sm transition-[box-shadow,border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-soft",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent-soft font-display text-lg font-semibold text-accent-strong">
          {room.name.trim()[0]?.toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-bold text-ink">{room.name}</h3>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
            <VisIcon className="size-3" aria-label={room.visibility} />
            {subjectLabel(room.subject)}
            {room.role === "owner" && <span>· Host</span>}
          </p>
        </div>
      </div>
      {room.description && <p className="mt-3 line-clamp-2 text-[13px] leading-relaxed text-ink-soft">{room.description}</p>}
      <div className="mt-auto flex items-center justify-between pt-4">
        <div className="flex -space-x-1.5">
          {(room.present ?? []).slice(0, 5).map((u) => (
            <UserAvatar key={u.id} name={u.displayName} color={u.avatarColor} image={u.image} size="xs" className="rounded-full ring-2 ring-surface" />
          ))}
        </div>
        {room.online > 0 ? (
          <Badge tone="sage">
            <span className="size-1.5 rounded-full bg-sage-strong" /> {room.online} studying now
          </Badge>
        ) : (
          <span className="flex items-center gap-1 text-xs text-muted">
            <Users className="size-3" />
            {room.members !== undefined ? `${room.members} member${room.members === 1 ? "" : "s"}` : "Quiet right now"}
          </span>
        )}
      </div>
    </Link>
  );
}
