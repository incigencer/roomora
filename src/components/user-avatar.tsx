import { cn } from "@/lib/utils";
import { initials } from "@/lib/avatar";
import type { PresenceStatus } from "@/lib/realtime/types";

const COLOR: Record<string, string> = {
  lavender: "bg-lavender text-purple-strong",
  sage: "bg-sage text-sage-strong",
  peach: "bg-peach text-peach-strong",
  pink: "bg-pink text-pink-strong",
  sky: "bg-sky text-sky-strong",
  butter: "bg-butter text-butter-strong",
};

const SIZE = {
  xs: "size-6 text-[10px]",
  sm: "size-8 text-[11px]",
  md: "size-10 text-[13px]",
  lg: "size-14 text-lg",
} as const;

export function UserAvatar({
  name,
  color,
  image,
  size = "md",
  status,
  className,
}: {
  name: string;
  color?: string;
  image?: string | null;
  size?: keyof typeof SIZE;
  status?: PresenceStatus;
  className?: string;
}) {
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" referrerPolicy="no-referrer" className={cn("rounded-full object-cover", SIZE[size])} />
      ) : (
        <span aria-hidden className={cn("grid place-items-center rounded-full font-bold", SIZE[size], COLOR[color ?? "lavender"] ?? COLOR.lavender)}>
          {initials(name)}
        </span>
      )}
      {status && <PresenceDot status={status} className="absolute -right-0.5 -bottom-0.5" />}
    </span>
  );
}

export const STATUS_LABEL: Record<PresenceStatus, string> = {
  focusing: "Focusing",
  break: "On break",
  idle: "Idle",
  away: "Away",
};

const DOT: Record<PresenceStatus, string> = {
  focusing: "bg-sage-strong",
  break: "bg-peach-strong",
  idle: "bg-[#c9c6cf]",
  away: "bg-transparent border-2 border-[#c9c6cf]",
};

export function PresenceDot({ status, className }: { status: PresenceStatus; className?: string }) {
  return (
    <span
      role="img"
      aria-label={STATUS_LABEL[status]}
      className={cn("block size-3 rounded-full ring-2 ring-surface", DOT[status], className)}
    />
  );
}
