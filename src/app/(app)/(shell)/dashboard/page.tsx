import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Compass, DoorOpen, Flame, Link2, Plus, Sparkles, Timer, Users } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { ActivityChart } from "@/components/dashboard/activity-chart";
import { InvitationsCard } from "@/components/dashboard/invitations-card";
import { RoomCard } from "@/components/rooms/room-card";
import { CreateRoomDialog, JoinRoomDialog } from "@/components/rooms/room-dialogs";
import { TimezoneSync } from "@/components/timezone-sync";
import { getDb } from "@/server/db";
import { getRecentActivity, getStudyStats } from "@/server/focus";
import { listMyRooms } from "@/server/rooms";
import { getHub } from "@/server/realtime";
import { requireViewer } from "@/server/session";
import { listFriendsAndRequests, listIncomingInvitations } from "@/server/social";
import { formatDuration, relativeTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

function greeting(tz: string) {
  const h = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: tz }).format(new Date()));
  if (h < 5) return "Burning the midnight oil";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const viewer = await requireViewer("/dashboard");
  const { welcome } = await searchParams;
  const db = await getDb();
  const tz = viewer.prefs.timezone;
  const [stats, activity, myRooms, invitations, friendLists] = await Promise.all([
    getStudyStats(db, viewer.id, tz),
    getRecentActivity(db, viewer.id, 6),
    listMyRooms(db, viewer.id),
    listIncomingInvitations(db, viewer.id),
    listFriendsAndRequests(db, viewer.id),
  ]);
  const hub = getHub();
  const online = hub?.onlineCounts(myRooms.map((r) => r.room.id)) ?? {};
  const firstName = viewer.displayName.split(" ")[0];

  const tiles = [
    { label: "Today", value: formatDuration(stats.todayMs), sub: `${stats.todaySessions} session${stats.todaySessions === 1 ? "" : "s"}`, icon: Timer, tone: "bg-lavender text-purple-strong" },
    { label: "This week", value: formatDuration(stats.weekMs), sub: "focused", icon: Sparkles, tone: "bg-sage text-sage-strong" },
    { label: "Sessions", value: String(stats.completedSessions), sub: `${formatDuration(stats.totalMs)} all time`, icon: CheckCircle2, tone: "bg-peach text-peach-strong" },
    { label: "Tasks done", value: String(stats.tasksCompleted), sub: stats.streakDays > 0 ? `${stats.streakDays}-day streak` : "Keep it gentle", icon: stats.streakDays > 0 ? Flame : CheckCircle2, tone: "bg-pink text-pink-strong" },
  ];

  return (
    <div className="space-y-6">
      <TimezoneSync current={tz} />
      <section className="flex flex-col gap-5 rounded-[28px] border border-line bg-surface p-6 shadow-soft sm:p-8 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-sm font-semibold text-accent-strong">{welcome ? "Welcome to Roomora" : greeting(tz)}</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            {welcome ? `Make yourself at home, ${firstName}.` : `Welcome back, ${firstName}!`}
          </h1>
          <p className="mt-2 max-w-md text-[15px] text-ink-soft">
            {stats.todayMs > 0 ? `You've focused for ${formatDuration(stats.todayMs)} today. Ready for a little more?` : "Your desk is ready whenever you are. Pick a room and start a timer."}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Link href="/room" className={buttonClass("primary", "lg", "col-span-2 sm:col-span-1")}>
            <DoorOpen /> Open my room
          </Link>
          <CreateRoomDialog
            trigger={
              <button className={buttonClass("secondary", "lg")}>
                <Plus /> Create room
              </button>
            }
          />
          <JoinRoomDialog
            trigger={
              <button className={buttonClass("secondary", "lg")}>
                <Link2 /> Join
              </button>
            }
          />
          <Link href="/rooms" className={buttonClass("ghost", "lg", "col-span-2 sm:col-span-1")}>
            <Compass /> Explore rooms
          </Link>
        </div>
      </section>

      <InvitationsCard invitations={invitations} friendRequests={friendLists.incoming.length} />

      <section aria-label="Study overview" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <Card key={t.label} className="p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-semibold text-muted">{t.label}</p>
              <span className={`grid size-8 place-items-center rounded-xl ${t.tone}`}>
                <t.icon className="size-4" />
              </span>
            </div>
            <p className="mt-2 text-2xl font-bold tracking-tight text-ink tabular sm:text-[28px]">{t.value}</p>
            <p className="text-xs text-muted">{t.sub}</p>
          </Card>
        ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Focus time this week</CardTitle>
              <span className="text-xs font-semibold text-muted tabular">{formatDuration(stats.weekMs)}</span>
            </CardHeader>
            <div className="px-5 pt-3 pb-5">
              <ActivityChart days={stats.week} />
            </div>
          </Card>

          <section aria-labelledby="my-rooms">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="my-rooms" className="text-[15px] font-bold text-ink">
                My rooms
              </h2>
              <Link href="/rooms" className="text-[13px] font-semibold text-accent-strong hover:underline">
                Explore
              </Link>
            </div>
            {myRooms.length === 0 ? (
              <Card>
                <EmptyState
                  icon={Users}
                  title="No group rooms yet"
                  action={
                    <CreateRoomDialog
                      trigger={
                        <button className={buttonClass("soft", "md")}>
                          <Plus /> Create a room
                        </button>
                      }
                    />
                  }
                >
                  Create a room for your friends or class, or find a public one to study alongside others.
                </EmptyState>
              </Card>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {myRooms.map(({ room, role }) => (
                  <RoomCard
                    key={room.id}
                    room={{ ...room, online: online[room.id] ?? 0, present: hub?.presentUsers(room.id) ?? [], role }}
                  />
                ))}
              </div>
            )}
          </section>
        </div>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
          </CardHeader>
          {activity.length === 0 ? (
            <EmptyState icon={Sparkles} title="Your story starts here" className="py-8">
              Finished focus sessions and completed tasks will show up here.
            </EmptyState>
          ) : (
            <ul className="px-3 pb-3">
              {activity.map((a) => (
                <li key={`${a.kind}-${a.id}`} className="flex items-center gap-3 rounded-xl px-2 py-2.5">
                  <span className={`grid size-8 shrink-0 place-items-center rounded-xl ${a.kind === "session" ? "bg-lavender text-purple-strong" : "bg-sage text-sage-strong"}`}>
                    {a.kind === "session" ? <Timer className="size-4" /> : <CheckCircle2 className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-ink">
                      {a.kind === "session" ? `${formatDuration(a.durationMs)} focus session` : a.title}
                    </p>
                    <p className="text-xs text-muted">
                      {a.kind === "session" ? (a.source === "group" ? "Group timer" : "Personal timer") : "Task completed"} · {relativeTime(a.at)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
