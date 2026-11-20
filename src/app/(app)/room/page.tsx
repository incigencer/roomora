import type { Metadata } from "next";
import { PersonalRoom } from "@/components/room/personal-room";
import { getDb } from "@/server/db";
import { getStudyStats } from "@/server/focus";
import { requireViewer } from "@/server/session";
import { listNotes, listTasks } from "@/server/tasks";

export const metadata: Metadata = { title: "My Room" };

export default async function PersonalRoomPage() {
  const v = await requireViewer("/room");
  const db = await getDb();
  const [tasks, notes, stats] = await Promise.all([listTasks(db, v.id), listNotes(db, v.id), getStudyStats(db, v.id, v.prefs.timezone)]);
  return (
    <PersonalRoom
      viewer={{ id: v.id, displayName: v.displayName, username: v.username, avatarColor: v.avatarColor, image: v.image, email: v.email }}
      tasks={tasks}
      notes={notes}
      prefs={{ ambientSound: v.prefs.ambientSound, ambientVolume: v.prefs.ambientVolume, spotifyUrl: v.prefs.spotifyUrl }}
      today={{ focusMs: stats.todayMs, sessions: stats.todaySessions }}
    />
  );
}
