"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents, TimerSnapshot } from "./types";
import type { TimerCommand } from "@/lib/timer/engine";

export type RoomoraSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "offline";

interface RealtimeContextValue {
  socket: RoomoraSocket | null;
  status: ConnectionStatus;
  /** Server clock estimate: Date.now() + offset. */
  serverNow: () => number;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

export function useRealtime() {
  const ctx = useContext(RealtimeContext);
  if (!ctx) throw new Error("useRealtime must be used inside <RealtimeProvider>");
  return ctx;
}

/**
 * One socket per tab. Timer displays are derived from server timestamps, so we estimate
 * the server/client clock offset (NTP-style, keeping the lowest-latency sample).
 */
export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const [socket, setSocket] = useState<RoomoraSocket | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const offset = useRef(0);

  useEffect(() => {
    const s: RoomoraSocket = io({ path: "/realtime", transports: ["websocket", "polling"], withCredentials: true });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the socket is an external system created on mount
    setSocket(s);

    const sync = async () => {
      let best = { rtt: Infinity, offset: 0 };
      for (let i = 0; i < 4; i++) {
        const t0 = Date.now();
        const serverTime = await new Promise<number | null>((resolve) => {
          const timer = setTimeout(() => resolve(null), 3000);
          s.emit("time:sync", (t) => {
            clearTimeout(timer);
            resolve(t);
          });
        });
        const t1 = Date.now();
        if (serverTime !== null && t1 - t0 < best.rtt) best = { rtt: t1 - t0, offset: serverTime - (t0 + t1) / 2 };
      }
      if (best.rtt !== Infinity) offset.current = best.offset;
    };

    s.on("connect", () => {
      setStatus("connected");
      void sync();
    });
    s.on("disconnect", () => setStatus("reconnecting"));
    s.on("connect_error", (err) => setStatus(err.message === "unauthorized" ? "offline" : "reconnecting"));

    const onVisibility = () => s.emit("presence:away", { away: document.visibilityState === "hidden" });
    document.addEventListener("visibilitychange", onVisibility);
    const resync = setInterval(() => void sync(), 5 * 60_000);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(resync);
      s.disconnect();
    };
  }, []);

  const serverNow = useCallback(() => Date.now() + offset.current, []);
  const value = useMemo(() => ({ socket, status, serverNow }), [socket, status, serverNow]);
  return <RealtimeContext value={value}>{children}</RealtimeContext>;
}

/** Current time as state, refreshed every `ms` (keeps render pure). */
export function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** Re-renders every `ms` while `active`. */
export function useTicker(active: boolean, ms = 250) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [active, ms]);
}

export function emitWithAck<T>(socket: RoomoraSocket | null, emit: (s: RoomoraSocket, ack: (r: { ok: true; data: T } | { ok: false; error: string }) => void) => void) {
  return new Promise<T>((resolve, reject) => {
    if (!socket?.connected) return reject(new Error("You're offline — reconnecting…"));
    const timer = setTimeout(() => reject(new Error("The server didn't respond. Please try again.")), 8000);
    emit(socket, (res) => {
      clearTimeout(timer);
      if (res.ok) resolve(res.data);
      else reject(new Error(res.error));
    });
  });
}

/** The viewer's personal timer, kept in sync across tabs and rooms. */
export function usePersonalTimer(initial: TimerSnapshot | null) {
  const { socket, status } = useRealtime();
  const [snap, setSnap] = useState<TimerSnapshot | null>(initial);

  useEffect(() => {
    if (!socket) return;
    const onState = (p: { timer: TimerSnapshot }) => setSnap((cur) => (cur && cur.state.version > p.timer.state.version ? cur : p.timer));
    socket.on("personal:state", onState);
    const load = () => socket.emit("personal:get", (r) => r.ok && setSnap(r.data));
    if (socket.connected) load();
    socket.on("connect", load);
    return () => {
      socket.off("personal:state", onState);
      socket.off("connect", load);
    };
  }, [socket]);

  const send = useCallback(
    async (command: TimerCommand) => {
      const next = await emitWithAck<TimerSnapshot>(socket, (s, ack) => s.emit("personal:command", { command }, ack));
      setSnap(next);
      return next;
    },
    [socket],
  );

  return { snap, send, connected: status === "connected" };
}

/**
 * Calls `onChange` whenever the server says this user's friends, invitations or notifications
 * changed, and on every (re)connect — a ping sent while the socket was still connecting or
 * offline would otherwise be missed.
 */
export function useSocialChanges(onChange: () => void) {
  const { socket } = useRealtime();
  const ref = useRef(onChange);
  useEffect(() => {
    ref.current = onChange;
  });
  useEffect(() => {
    if (!socket) return;
    const fire = () => ref.current();
    socket.on("social:changed", fire);
    socket.on("connect", fire);
    return () => {
      socket.off("social:changed", fire);
      socket.off("connect", fire);
    };
  }, [socket]);
}
