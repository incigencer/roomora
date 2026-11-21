"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Maximize2, Minimize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LogoMark } from "@/components/logo";
import { ConnectionBadge, ProfileMenu, type ShellViewer } from "@/components/app-shell";
import { NotificationsBell } from "@/components/notifications-bell";
import { cn } from "@/lib/utils";

const FOCUS_KEY = "roomora:focus-mode";

/**
 * Focus Mode is a personal UI preference: it only changes this viewer's layout, is remembered
 * in this browser, toggles with the "F" key and exits with Escape.
 */
export function useFocusMode() {
  const [focus, setFocus] = useState(false);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from browser storage after mount
      setFocus(localStorage.getItem(FOCUS_KEY) === "1");
    } catch {}
  }, []);

  const set = useCallback((v: boolean) => {
    setFocus(v);
    try {
      localStorage.setItem(FOCUS_KEY, v ? "1" : "0");
    } catch {}
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (e.key === "Escape" && focus) set(false);
      if ((e.key === "f" || e.key === "F") && !e.metaKey && !e.ctrlKey && !e.altKey) set(!focus);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focus, set]);

  return [focus, set] as const;
}

export function FocusToggle({ focus, onChange }: { focus: boolean; onChange: (v: boolean) => void }) {
  return (
    <Button
      variant={focus ? "soft" : "secondary"}
      size="sm"
      onClick={() => onChange(!focus)}
      aria-pressed={focus}
      title={focus ? "Exit Focus Mode (Esc)" : "Focus Mode (F)"}
    >
      {focus ? <Minimize2 /> : <Maximize2 />}
      <span className="hidden sm:inline">{focus ? "Exit focus" : "Focus mode"}</span>
    </Button>
  );
}

export function RoomTopBar({
  viewer,
  title,
  subtitle,
  children,
}: {
  viewer: ShellViewer;
  title: string;
  subtitle?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-bg/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-2 px-3 sm:gap-3 sm:px-5">
        <Link href="/dashboard" className="flex shrink-0 items-center gap-1.5 rounded-xl p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Back to dashboard">
          <ArrowLeft className="size-4" />
          <LogoMark className="size-6" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[15px] font-bold text-ink sm:text-base">{title}</h1>
          {subtitle && <div className="truncate text-xs text-muted">{subtitle}</div>}
        </div>
        <ConnectionBadge />
        <div className="flex items-center gap-1.5 sm:gap-2">{children}</div>
        <NotificationsBell />
        <ProfileMenu viewer={viewer} />
      </div>
    </header>
  );
}

export function Panel({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-[var(--radius-card)] border border-line bg-surface shadow-soft", className)} {...props} />;
}

export function MobileTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: T; label: string; badge?: number }[];
  value: T;
  onChange: (t: T) => void;
}) {
  return (
    <div role="tablist" aria-label="Room sections" className="sticky top-16 z-30 flex gap-1 border-b border-line/70 bg-bg/90 px-3 py-2 backdrop-blur-md lg:hidden">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            "relative flex-1 rounded-xl py-2 text-[13px] font-semibold transition-colors",
            value === t.id ? "bg-surface text-ink shadow-soft-sm" : "text-muted hover:text-ink",
          )}
        >
          {t.label}
          {!!t.badge && (
            <span className="absolute top-1 right-2 grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">
              {t.badge > 9 ? "9+" : t.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function SideTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: T; label: string; badge?: number }[];
  value: T;
  onChange: (t: T) => void;
}) {
  return (
    <div role="tablist" className="flex gap-1 border-b border-line px-3 pt-2">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            "relative -mb-px flex items-center gap-1.5 border-b-2 px-2.5 pt-1.5 pb-2.5 text-[13px] font-semibold transition-colors",
            value === t.id ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink",
          )}
        >
          {t.label}
          {!!t.badge && <span className="grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">{t.badge > 9 ? "9+" : t.badge}</span>}
        </button>
      ))}
    </div>
  );
}
