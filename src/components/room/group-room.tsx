"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { DoorOpen, Eye, LogOut, MoreHorizontal, Settings, Trash2, UserPlus, Users } from "lucide-react";
import { deleteRoomAction, leaveRoomAction, updatePreferencesAction } from "@/app/actions";
import type { ShellViewer } from "@/components/app-shell";
import { TaskList, useTaskStore } from "@/components/tasks/task-list";
import { GroupTimer, PersonalTimer } from "@/components/timer/timers";
import { buttonClass, Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { usePersonalTimer, useRealtime } from "@/lib/realtime/client";
import type { TaskVisibility } from "@/lib/realtime/types";
import { useRoom } from "@/lib/realtime/use-room";
import { subjectLabel } from "@/lib/rooms";
import { playChime } from "@/lib/sound";
import type { NoteDTO, TaskDTO } from "@/server/tasks";
import { cn } from "@/lib/utils";
import { ChatPanel } from "./chat-panel";
import { InviteDialog } from "./invite-dialog";
import { MusicPlayer } from "./music-player";
import { NotesPanel } from "./notes-panel";
import { ParticipantList } from "./participant-list";
import { RoomSettingsDialog, type RoomFormValue } from "@/components/rooms/room-dialogs";
import { FocusToggle, MobileTabs, Panel, RoomTopBar, SideTabs, useFocusMode } from "./room-shell";

export interface GroupRoomProps {
  viewer: ShellViewer;
  room: {
    id: string;
    name: string;
    description: string | null;
    subject: string;
    visibility: "public" | "unlisted" | "private";
    theme: string;
    maxParticipants: number | null;
    membersCanControlTimer: boolean;
  };
  tasks: TaskDTO[];
  notes: NoteDTO[];
  prefs: { ambientSound: string; ambientVolume: number; spotifyUrl: string | null; taskVisibility: TaskVisibility };
}

type Side = "chat" | "notes" | "sounds";
type MobileTab = "timer" | "tasks" | "people" | "chat";

const VISIBILITY_LABEL: Record<TaskVisibility, string> = {
  private: "Only me",
  progress: "Progress only",
  tasks: "Tasks & progress",
};

export function GroupRoom({ viewer, room, tasks, notes, prefs }: GroupRoomProps) {
  const router = useRouter();
  const toast = useToast();
  const { status } = useRealtime();
  const [focus, setFocus] = useFocusMode();
  const [side, setSide] = useState<Side>("chat");
  const [tab, setTab] = useState<MobileTab>("timer");
  const [unread, setUnread] = useState(0);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [visibility, setVisibility] = useState<TaskVisibility>(prefs.taskVisibility);
  const taskStore = useTaskStore(tasks);
  const personal = usePersonalTimer(null);

  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const chatVisible = !focus && (isDesktop ? side === "chat" : tab === "chat");
  const live = useRoom(room.id, {
    onPhaseCompleted: (phase) => playChime(phase === "focus" ? "focus-end" : "break-end"),
    onMessage: (m) => {
      if (m.author.id !== viewer.id && !chatVisibleRef.current) setUnread((n) => n + 1);
    },
  });
  const chatVisibleRef = useLatest(chatVisible);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading chat clears the badge
    if (chatVisible) setUnread(0);
  }, [chatVisible]);

  // Settings changed by the host: re-fetch room metadata.
  useEffect(() => {
    if (live.roomVersion > 0) router.refresh();
  }, [live.roomVersion, router]);

  const { socket } = useRealtime();
  useEffect(() => {
    if (!socket) return;
    const onPhase = (p: { scope: string; phase: string }) => p.scope === "personal" && playChime(p.phase === "focus" ? "focus-end" : "break-end");
    socket.on("phase:completed", onPhase);
    return () => {
      socket.off("phase:completed", onPhase);
    };
  }, [socket]);

  if (live.connection === "removed") {
    const msg = live.removedReason === "deleted" ? "This room was closed by its host." : live.removedReason === "banned" ? "You've been removed from this room and can't rejoin." : "You've left this room.";
    return <RoomNotice title="You're no longer in this room" message={msg} />;
  }
  if (live.connection === "error" && !live.timer) {
    return <RoomNotice title="Can't open this room" message={live.error ?? "Something went wrong."} />;
  }

  const presence = [...live.presence.values()];
  const me = live.me;
  const settingsInitial: RoomFormValue = {
    name: room.name,
    description: room.description ?? "",
    subject: room.subject,
    visibility: room.visibility,
    maxParticipants: room.maxParticipants ? String(room.maxParticipants) : "",
    membersCanControlTimer: room.membersCanControlTimer,
    theme: room.theme,
  };

  const visibilityMenu = (
    <Menu>
      <MenuTrigger asChild>
        <button className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-surface-2 hover:text-ink" aria-label={`Task sharing: ${VISIBILITY_LABEL[visibility]}`}>
          <Eye className="size-3.5" /> {VISIBILITY_LABEL[visibility]}
        </button>
      </MenuTrigger>
      <MenuContent className="w-64">
        <MenuLabel>Who sees your tasks in rooms</MenuLabel>
        {(Object.keys(VISIBILITY_LABEL) as TaskVisibility[]).map((v) => (
          <MenuItem
            key={v}
            onSelect={async () => {
              const prev = visibility;
              setVisibility(v);
              const res = await updatePreferencesAction({ taskVisibility: v });
              if (!res.ok) {
                setVisibility(prev);
                toast(res.error, "error");
              }
            }}
            className={cn(visibility === v && "bg-accent-soft")}
          >
            <span>
              <span className="block">{VISIBILITY_LABEL[v]}</span>
              <span className="block text-xs font-normal text-muted">
                {v === "private" ? "Your tasks stay private" : v === "progress" ? "Others see how many you've finished" : "Others see your task titles too"}
              </span>
            </span>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );

  const chat = (
    <ChatPanel
      roomId={room.id}
      viewerId={viewer.id}
      messages={live.messages}
      blocked={live.blocked}
      canModerate={me?.canModerate ?? false}
      mutedUntil={me?.mutedUntil ?? null}
      onSend={live.sendMessage}
      onDelete={live.deleteMessage}
      disabled={live.connection !== "joined" || status !== "connected"}
      className="h-full"
    />
  );

  return (
    <div className="flex min-h-dvh flex-col" data-room-theme={room.theme}>
      <RoomTopBar
        viewer={viewer}
        title={room.name}
        subtitle={
          <span className="flex items-center gap-1.5">
            {subjectLabel(room.subject)} · <Users className="size-3" /> {presence.length} online
          </span>
        }
      >
        <Button variant="secondary" size="sm" onClick={() => setInviteOpen(true)} aria-label="Invite friends">
          <UserPlus /> <span className="hidden sm:inline">Invite friends</span>
        </Button>
        <FocusToggle focus={focus} onChange={setFocus} />
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Room options">
              <MoreHorizontal />
            </Button>
          </MenuTrigger>
          <MenuContent>
            {me?.role === "owner" && (
              <MenuItem onSelect={() => setSettingsOpen(true)}>
                <Settings /> Room settings
              </MenuItem>
            )}
            <MenuItem onSelect={() => router.push("/room")}>
              <DoorOpen /> Go to my room
            </MenuItem>
            <MenuSeparator />
            {me?.role === "owner" ? (
              <MenuItem danger onSelect={() => setConfirmDelete(true)}>
                <Trash2 /> Delete room
              </MenuItem>
            ) : (
              <MenuItem
                danger
                onSelect={async () => {
                  const res = await leaveRoomAction(room.id);
                  if (!res.ok) return toast(res.error, "error");
                  router.push("/dashboard");
                }}
              >
                <LogOut /> Leave room
              </MenuItem>
            )}
          </MenuContent>
        </Menu>
      </RoomTopBar>

      {!focus && (
        <MobileTabs
          tabs={[
            { id: "timer", label: "Timers" },
            { id: "tasks", label: "Tasks" },
            { id: "people", label: `People ${presence.length || ""}`.trim() },
            { id: "chat", label: "Chat", badge: unread },
          ]}
          value={tab}
          onChange={setTab}
        />
      )}

      {live.connection === "joining" && !live.timer ? (
        <LoadingState label="Joining room…" className="flex-1" />
      ) : (
        // On desktop the room fills the viewport exactly. lg:flex-none matters: in this flex column
        // flex-1 would override the fixed height and let the grid (and its chat) grow with content.
        // On small screens the single column is minmax(0,1fr) so long unbreakable content (e.g. a
        // truncated reply quote) can't widen the page past the viewport.
        <main
          className={cn(
            "mx-auto grid w-full max-w-[1600px] flex-1 gap-4 p-3 sm:p-5",
            focus ? "max-w-4xl grid-cols-1 content-start pt-6" : "grid-cols-[minmax(0,1fr)] lg:h-[calc(100dvh-4rem)] lg:flex-none lg:grid-cols-[300px_minmax(0,1fr)_350px] lg:grid-rows-[minmax(0,1fr)]",
          )}
        >
          {!focus && (
            <Panel className={cn("min-h-0 flex-col lg:flex", tab === "tasks" ? "flex" : "hidden")}>
              <TaskList store={taskStore} className="h-full" headerExtra={visibilityMenu} />
            </Panel>
          )}

          <div className={cn("scrollbar-soft flex min-h-0 flex-col gap-4 lg:flex lg:overflow-y-auto", focus || tab === "timer" ? "flex" : "hidden")}>
            <Panel className={cn("flex flex-col items-center px-5 py-6", focus && "py-10")}>
              <GroupTimer timer={live.timer} canControl={me?.canControlTimer ?? false} onCommand={live.groupCommand} size={focus ? "xl" : "lg"} className="w-full max-w-lg" />
            </Panel>
            <Panel className="flex flex-col items-center px-5 py-5">
              <PersonalTimer snap={personal.snap} send={personal.send} size="sm" compact className="w-full max-w-lg" />
            </Panel>
            {focus && (
              <Panel className="max-h-[36dvh] min-h-0 overflow-hidden">
                <TaskList store={taskStore} className="h-full max-h-[36dvh]" />
              </Panel>
            )}
          </div>

          {!focus && (
            <div className={cn("min-h-0 flex-col gap-4 lg:flex", tab === "people" || tab === "chat" ? "flex" : "hidden")}>
              <Panel className={cn("scrollbar-soft max-h-[38%] min-h-0 shrink-0 overflow-y-auto lg:block", tab === "people" ? "block max-h-none" : "hidden")}>
                {presence.length === 0 ? <EmptyState title="Just you for now" className="py-6" /> : <ParticipantList roomId={room.id} viewerId={viewer.id} viewerRole={me?.role ?? null} presence={presence} />}
              </Panel>
              {/* Fixed height on small screens (viewport minus top bar, tabs and padding) so a long chat
                  scrolls inside the panel instead of stretching the page. */}
              <Panel className={cn("h-[calc(100dvh-9rem)] min-h-80 flex-col overflow-hidden lg:flex lg:h-auto lg:min-h-0 lg:flex-1", tab === "chat" ? "flex" : "hidden")}>
                <div className="hidden lg:block">
                  <SideTabs
                    tabs={[
                      { id: "chat", label: "Chat", badge: unread },
                      { id: "notes", label: "Notes" },
                      { id: "sounds", label: "Ambience" },
                    ]}
                    value={side}
                    onChange={setSide}
                  />
                </div>
                <div className={cn("min-h-0 flex-1", side === "chat" ? "lg:flex" : "lg:hidden", tab === "chat" ? "flex" : "hidden", "flex-col")}>{chat}</div>
                <div className={cn("scrollbar-soft min-h-0 flex-1 overflow-y-auto p-4", side === "notes" ? "hidden lg:block" : "hidden")}>
                  <NotesPanel initialNotes={notes} />
                </div>
                <div className={cn("scrollbar-soft min-h-0 flex-1 overflow-y-auto p-4", side === "sounds" ? "hidden lg:block" : "hidden")}>
                  <MusicPlayer initialSound={prefs.ambientSound} initialVolume={prefs.ambientVolume} initialSpotify={prefs.spotifyUrl} />
                </div>
              </Panel>
            </div>
          )}
        </main>
      )}

      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} roomId={room.id} visibility={room.visibility} canModerate={me?.canModerate ?? false} />
      <RoomSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} roomId={room.id} initial={settingsInitial} onSaved={() => router.refresh()} />
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent title="Delete this room?" description="Everyone will be removed and the room will disappear from Explore. Study history stays in each person's stats.">
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                const res = await deleteRoomAction(room.id);
                if (!res.ok) return toast(res.error, "error");
                router.push("/dashboard");
              }}
            >
              <Trash2 /> Delete room
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => true,
  );
}

function useLatest<T>(value: T) {
  const [ref] = useState(() => ({ current: value }));
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}

function RoomNotice({ title, message }: { title: string; message: string }) {
  return (
    <div className="grid min-h-dvh place-items-center px-4">
      <Panel className="w-full max-w-md">
        <EmptyState
          icon={DoorOpen}
          title={title}
          action={
            <Link href="/dashboard" className={buttonClass("primary")}>
              Back to dashboard
            </Link>
          }
        >
          {message}
        </EmptyState>
      </Panel>
    </div>
  );
}
