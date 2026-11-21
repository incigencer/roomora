"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { emitWithAck, useRealtime } from "./client";
import type { ChatMessageDTO, PresenceEntry, RoomSnapshot, TimerSnapshot } from "./types";
import type { TimerCommand } from "@/lib/timer/engine";

export type RoomConnection = "joining" | "joined" | "error" | "removed";

export interface RoomLiveState {
  timer: TimerSnapshot | null;
  presence: Map<string, PresenceEntry>;
  messages: ChatMessageDTO[];
  me: RoomSnapshot["me"] | null;
  blocked: Set<string>;
  connection: RoomConnection;
  error: string | null;
  removedReason: "kicked" | "banned" | "deleted" | null;
  /** Bumps when the room's settings change (the page should refresh its data). */
  roomVersion: number;
}

const initial: RoomLiveState = {
  timer: null,
  presence: new Map(),
  messages: [],
  me: null,
  blocked: new Set(),
  connection: "joining",
  error: null,
  removedReason: null,
  roomVersion: 0,
};

/**
 * Joins a room over the realtime socket and keeps its live state: the authoritative
 * group timer, presence and chat. Re-joins automatically after reconnects.
 */
export function useRoom(roomId: string, opts: { onPhaseCompleted?: (phase: string) => void; onMessage?: (m: ChatMessageDTO) => void } = {}) {
  const { socket } = useRealtime();
  const [state, setState] = useState<RoomLiveState>(initial);
  const optsRef = useRef(opts);
  useEffect(() => {
    optsRef.current = opts;
  });

  useEffect(() => {
    if (!socket) return;
    let cancelled = false;

    const join = () => {
      setState((s) => ({ ...s, connection: s.connection === "removed" ? "removed" : "joining" }));
      socket.emit("room:join", { roomId }, (res) => {
        if (cancelled) return;
        if (!res.ok) {
          setState((s) => ({ ...s, connection: "error", error: res.error }));
          return;
        }
        const snap = res.data;
        setState((s) => ({
          ...s,
          timer: snap.timer,
          presence: new Map(snap.presence.map((p) => [p.id, p])),
          messages: snap.messages,
          me: snap.me,
          blocked: new Set(snap.blockedUserIds),
          connection: "joined",
          error: null,
        }));
      });
    };

    const onGroup = (p: { roomId: string; timer: TimerSnapshot }) => {
      if (p.roomId !== roomId) return;
      setState((s) => (s.timer && s.timer.state.version > p.timer.state.version ? s : { ...s, timer: p.timer }));
    };
    const onPresence = (p: { roomId: string; entry: PresenceEntry }) => {
      if (p.roomId !== roomId) return;
      setState((s) => {
        const presence = new Map(s.presence);
        presence.set(p.entry.id, p.entry);
        return { ...s, presence };
      });
    };
    const onLeave = (p: { roomId: string; userId: string }) => {
      if (p.roomId !== roomId) return;
      setState((s) => {
        const presence = new Map(s.presence);
        presence.delete(p.userId);
        return { ...s, presence };
      });
    };
    const onMessage = (m: ChatMessageDTO) => {
      if (m.roomId !== roomId) return;
      setState((s) => (s.messages.some((x) => x.id === m.id) ? s : { ...s, messages: [...s.messages, m].slice(-200) }));
      optsRef.current.onMessage?.(m);
    };
    const onDeleted = (p: { roomId: string; messageId: string }) => {
      if (p.roomId !== roomId) return;
      setState((s) => ({
        ...s,
        // Replies to the deleted message keep their place but lose the quoted text.
        messages: s.messages
          .filter((m) => m.id !== p.messageId)
          .map((m) => (m.replyTo?.id === p.messageId ? { ...m, replyTo: { ...m.replyTo, body: null } } : m)),
      }));
    };
    const onRemoved = (p: { roomId: string; reason: "kicked" | "banned" | "deleted" }) => {
      if (p.roomId !== roomId) return;
      setState((s) => ({ ...s, connection: "removed", removedReason: p.reason }));
    };
    const onRole = (p: { roomId: string } & RoomSnapshot["me"]) => {
      if (p.roomId !== roomId) return;
      const { roomId: _r, ...me } = p;
      void _r;
      setState((s) => ({ ...s, me }));
    };
    const onUpdated = (p: { roomId: string }) => {
      if (p.roomId === roomId) setState((s) => ({ ...s, roomVersion: s.roomVersion + 1 }));
    };
    const onBlocks = (p: { blockedUserIds: string[] }) => setState((s) => ({ ...s, blocked: new Set(p.blockedUserIds) }));
    const onPhase = (p: { scope: string; roomId?: string; phase: string }) => {
      if (p.scope === "group" && p.roomId === roomId) optsRef.current.onPhaseCompleted?.(p.phase);
    };

    socket.on("group:state", onGroup);
    socket.on("presence:update", onPresence);
    socket.on("presence:leave", onLeave);
    socket.on("chat:message", onMessage);
    socket.on("chat:deleted", onDeleted);
    socket.on("room:removed", onRemoved);
    socket.on("room:role", onRole);
    socket.on("room:updated", onUpdated);
    socket.on("blocks:update", onBlocks);
    socket.on("phase:completed", onPhase);
    socket.on("connect", join);
    if (socket.connected) join();

    return () => {
      cancelled = true;
      socket.emit("room:leave", { roomId });
      socket.off("group:state", onGroup);
      socket.off("presence:update", onPresence);
      socket.off("presence:leave", onLeave);
      socket.off("chat:message", onMessage);
      socket.off("chat:deleted", onDeleted);
      socket.off("room:removed", onRemoved);
      socket.off("room:role", onRole);
      socket.off("room:updated", onUpdated);
      socket.off("blocks:update", onBlocks);
      socket.off("phase:completed", onPhase);
      socket.off("connect", join);
    };
  }, [socket, roomId]);

  const groupCommand = useCallback(
    async (command: TimerCommand) => {
      const timer = await emitWithAck<TimerSnapshot>(socket, (s, ack) => s.emit("group:command", { roomId, command }, ack));
      setState((s) => (s.timer && s.timer.state.version > timer.state.version ? s : { ...s, timer }));
    },
    [socket, roomId],
  );

  const sendMessage = useCallback(
    (body: string, replyToId?: string | null) =>
      emitWithAck<ChatMessageDTO>(socket, (s, ack) => s.emit("chat:send", { roomId, body, replyToId: replyToId ?? null }, ack)),
    [socket, roomId],
  );

  const deleteMessage = useCallback(
    (messageId: string) => emitWithAck<undefined>(socket, (s, ack) => s.emit("chat:delete", { roomId, messageId }, ack)),
    [socket, roomId],
  );

  return { ...state, groupCommand, sendMessage, deleteMessage };
}
