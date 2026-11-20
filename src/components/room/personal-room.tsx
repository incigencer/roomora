"use client";

import { useEffect, useState } from "react";
import { usePersonalTimer } from "@/lib/realtime/client";
import { useRealtime } from "@/lib/realtime/client";
import { playChime } from "@/lib/sound";
import type { TaskDTO, NoteDTO } from "@/server/tasks";
import type { ShellViewer } from "@/components/app-shell";
import { TaskList, useTaskStore } from "@/components/tasks/task-list";
import { PersonalTimer } from "@/components/timer/timers";
import { cn, formatDuration } from "@/lib/utils";
import { MusicPlayer } from "./music-player";
import { NotesPanel } from "./notes-panel";
import { FocusToggle, MobileTabs, Panel, RoomTopBar, SideTabs, useFocusMode } from "./room-shell";

export interface PersonalRoomProps {
  viewer: ShellViewer;
  tasks: TaskDTO[];
  notes: NoteDTO[];
  prefs: { ambientSound: string; ambientVolume: number; spotifyUrl: string | null };
  today: { focusMs: number; sessions: number };
}

type Side = "notes" | "sounds";
type MobileTab = "timer" | "tasks" | "notes" | "sounds";

/** The viewer's private desk: their personal timer, tasks, notes and ambience. No chat. */
export function PersonalRoom({ viewer, tasks, notes, prefs, today }: PersonalRoomProps) {
  const { snap, send } = usePersonalTimer(null);
  const { socket } = useRealtime();
  const [focus, setFocus] = useFocusMode();
  const [side, setSide] = useState<Side>("notes");
  const [tab, setTab] = useState<MobileTab>("timer");
  const taskStore = useTaskStore(tasks);

  useEffect(() => {
    if (!socket) return;
    const onPhase = (p: { scope: string; phase: string }) => p.scope === "personal" && playChime(p.phase === "focus" ? "focus-end" : "break-end");
    socket.on("phase:completed", onPhase);
    return () => {
      socket.off("phase:completed", onPhase);
    };
  }, [socket]);

  const notesPanel = <NotesPanel initialNotes={notes} />;
  const musicPanel = <MusicPlayer initialSound={prefs.ambientSound} initialVolume={prefs.ambientVolume} initialSpotify={prefs.spotifyUrl} />;

  return (
    <div className="flex min-h-dvh flex-col" data-room-theme="sage">
      <RoomTopBar viewer={viewer} title="My Room" subtitle="Your private desk">
        <FocusToggle focus={focus} onChange={setFocus} />
      </RoomTopBar>

      {!focus && (
        <MobileTabs
          tabs={[
            { id: "timer", label: "Timer" },
            { id: "tasks", label: "Tasks" },
            { id: "notes", label: "Notes" },
            { id: "sounds", label: "Sounds" },
          ]}
          value={tab}
          onChange={setTab}
        />
      )}

      <main
        className={cn(
          "mx-auto grid w-full max-w-[1600px] flex-1 gap-4 p-3 sm:p-5",
          focus ? "max-w-3xl grid-cols-1 content-start pt-8" : "lg:h-[calc(100dvh-4rem)] lg:grid-cols-[320px_minmax(0,1fr)_340px]",
        )}
      >
        {!focus && (
          <Panel className={cn("min-h-0 flex-col lg:flex", tab === "tasks" ? "flex" : "hidden")}>
            <TaskList store={taskStore} className="h-full" />
          </Panel>
        )}

        <div className={cn("flex min-h-0 flex-col gap-4 lg:flex", focus || tab === "timer" ? "flex" : "hidden")}>
          <Panel className={cn("flex flex-1 flex-col items-center justify-center px-5 py-8", focus && "py-12")}>
            <PersonalTimer snap={snap} send={send} size={focus ? "xl" : "lg"} className="w-full max-w-md" />
          </Panel>
          {!focus && (
            <Panel className="grid grid-cols-2 divide-x divide-line">
              <div className="px-5 py-4">
                <p className="text-xs font-semibold text-muted">Focused today</p>
                <p className="text-xl font-bold text-ink tabular">{formatDuration(today.focusMs)}</p>
              </div>
              <div className="px-5 py-4">
                <p className="text-xs font-semibold text-muted">Sessions today</p>
                <p className="text-xl font-bold text-ink tabular">{today.sessions}</p>
              </div>
            </Panel>
          )}
          {focus && (
            <Panel className="max-h-[40dvh] min-h-0 overflow-hidden">
              <TaskList store={taskStore} className="h-full max-h-[40dvh]" />
            </Panel>
          )}
        </div>

        {!focus && (
          <Panel className={cn("min-h-0 flex-col overflow-hidden lg:flex", tab === "notes" || tab === "sounds" ? "flex" : "hidden")}>
            <div className="hidden lg:block">
              <SideTabs
                tabs={[
                  { id: "notes", label: "Notes" },
                  { id: "sounds", label: "Ambience" },
                ]}
                value={side}
                onChange={setSide}
              />
            </div>
            <div className="scrollbar-soft min-h-0 flex-1 overflow-y-auto p-4">
              <div className={cn(side === "notes" ? "lg:block" : "lg:hidden", tab === "notes" ? "block" : "hidden")}>{notesPanel}</div>
              <div className={cn(side === "sounds" ? "lg:block" : "lg:hidden", tab === "sounds" ? "block" : "hidden")}>{musicPanel}</div>
            </div>
          </Panel>
        )}
      </main>
    </div>
  );
}
