import { cn } from "@/lib/utils";

/** Roomora mark: a soft arched window — a room with light coming in. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-7", className)}>
      <rect x="1" y="1" width="30" height="30" rx="9" fill="var(--lavender)" />
      <path d="M10 25V14.5a6 6 0 0 1 12 0V25" fill="var(--surface)" stroke="var(--purple)" strokeWidth="2" strokeLinecap="round" />
      <path d="M16 9v16M10.5 17h11" stroke="var(--purple)" strokeWidth="1.6" strokeLinecap="round" opacity=".55" />
      <circle cx="24.5" cy="8" r="2" fill="var(--peach-strong)" opacity=".8" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark />
      <span className="font-display text-[19px] font-semibold tracking-tight text-ink">Roomora</span>
    </span>
  );
}
