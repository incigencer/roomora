"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Compass, DoorOpen, LayoutDashboard, LogOut, Settings, Users, Wifi, WifiOff } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { Logo } from "@/components/logo";
import { NotificationsBell } from "@/components/notifications-bell";
import { UserAvatar } from "@/components/user-avatar";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { ToastProvider } from "@/components/ui/toast";
import { RealtimeProvider, useRealtime } from "@/lib/realtime/client";
import { cn } from "@/lib/utils";

export interface ShellViewer {
  id: string;
  displayName: string;
  username: string;
  avatarColor: string;
  image: string | null;
  email: string;
}

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/room", label: "My Room", icon: DoorOpen },
  { href: "/rooms", label: "Explore", icon: Compass },
  { href: "/friends", label: "Friends", icon: Users },
];

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <RealtimeProvider>{children}</RealtimeProvider>
    </ToastProvider>
  );
}

export function ConnectionBadge() {
  const { status } = useRealtime();
  if (status === "connected") return null;
  const offline = status === "offline";
  return (
    <span
      role="status"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
        offline ? "bg-danger-soft text-danger" : "bg-butter text-butter-strong",
      )}
    >
      {offline ? <WifiOff className="size-3" /> : <Wifi className="size-3 animate-breathe" />}
      {offline ? "Signed out — please sign in again" : status === "connecting" ? "Connecting…" : "Reconnecting…"}
    </span>
  );
}

export function ProfileMenu({ viewer }: { viewer: ShellViewer }) {
  const router = useRouter();
  return (
    <Menu>
      <MenuTrigger className="rounded-full" aria-label="Account menu">
        <UserAvatar name={viewer.displayName} color={viewer.avatarColor} image={viewer.image} size="sm" />
      </MenuTrigger>
      <MenuContent className="w-60">
        <MenuLabel>
          <span className="block truncate text-sm font-semibold text-ink">{viewer.displayName}</span>
          <span className="block truncate font-medium">@{viewer.username}</span>
        </MenuLabel>
        <MenuSeparator />
        <MenuItem onSelect={() => router.push("/settings")}>
          <Settings /> Settings
        </MenuItem>
        <MenuItem
          onSelect={async () => {
            await authClient.signOut();
            window.location.href = "/";
          }}
        >
          <LogOut /> Sign out
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

export function TopNav({ viewer, children }: { viewer: ShellViewer; children?: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-bg/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-3 px-4 sm:px-6">
        <Link href="/dashboard" className="shrink-0 rounded-lg" aria-label="Roomora dashboard">
          <Logo />
        </Link>
        <nav aria-label="Main" className="ml-2 hidden items-center gap-1 md:flex">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/"));
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-colors",
                  active ? "bg-surface text-ink shadow-soft-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink",
                )}
              >
                <Icon className="size-4" />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
          {children}
          <ConnectionBadge />
          <NotificationsBell />
          <ProfileMenu viewer={viewer} />
        </div>
      </div>
      <nav aria-label="Main" className="flex border-t border-line/70 md:hidden">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn("flex flex-1 items-center justify-center gap-1.5 py-2.5 text-xs font-semibold", active ? "text-accent-strong" : "text-muted")}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
