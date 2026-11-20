import type { Metadata } from "next";
import Link from "next/link";
import { DoorClosed } from "lucide-react";
import { GroupRoom } from "@/components/room/group-room";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { getDb } from "@/server/db";
import { AccessError, getRoom, joinRoom } from "@/server/rooms";
import { requireViewer } from "@/server/session";
import { listNotes, listTasks } from "@/server/tasks";

export async function generateMetadata({ params }: { params: Promise<{ roomId: string }> }): Promise<Metadata> {
  const { roomId } = await params;
  const room = await getRoom(await getDb(), roomId);
  // Only public room names are exposed in titles.
  return { title: room && room.visibility === "public" ? room.name : "Study room" };
}

export default async function GroupRoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  const v = await requireViewer(`/r/${roomId}`);
  const db = await getDb();

  let room;
  try {
    // Public rooms are joined on first visit; private/unlisted rooms require existing membership.
    room = (await joinRoom(db, roomId, v.id)).room;
  } catch (e) {
    const banned = e instanceof AccessError && e.code === "banned";
    return (
      <div className="grid min-h-dvh place-items-center px-4">
        <div className="w-full max-w-md rounded-3xl border border-line bg-surface shadow-soft">
          <EmptyState
            icon={DoorClosed}
            title={banned ? "You can't join this room" : "Room not found"}
            action={
              <Link href="/dashboard" className={buttonClass("primary")}>
                Back to dashboard
              </Link>
            }
          >
            {banned ? "The host has removed you from this room." : "This room doesn't exist, was closed, or needs an invitation link to join."}
          </EmptyState>
        </div>
      </div>
    );
  }

  const [tasks, notes] = await Promise.all([listTasks(db, v.id), listNotes(db, v.id)]);
  return (
    <GroupRoom
      key={room.id}
      viewer={{ id: v.id, displayName: v.displayName, username: v.username, avatarColor: v.avatarColor, image: v.image, email: v.email }}
      room={{
        id: room.id,
        name: room.name,
        description: room.description,
        subject: room.subject,
        visibility: room.visibility,
        theme: room.theme,
        maxParticipants: room.maxParticipants,
        membersCanControlTimer: room.membersCanControlTimer,
      }}
      tasks={tasks}
      notes={notes}
      prefs={{ ambientSound: v.prefs.ambientSound, ambientVolume: v.prefs.ambientVolume, spotifyUrl: v.prefs.spotifyUrl, taskVisibility: v.prefs.taskVisibility }}
    />
  );
}
