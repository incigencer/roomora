import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { getDb } from "../db";
import { getSessionFromHeaders } from "../auth";
import { env } from "../env";
import { loadSocketUser, RealtimeHub } from "./hub";

const g = globalThis as unknown as { __roomoraHub?: RealtimeHub };

/** The live hub, if the realtime server is running in this process. */
export function getHub(): RealtimeHub | null {
  return g.__roomoraHub ?? null;
}

export async function attachRealtime(httpServer: HttpServer) {
  const db = await getDb();
  const allowedOrigins = new Set([new URL(env.appUrl).origin, ...(env.newprep?.frameAncestors.split(/\s+/).filter(Boolean) ?? [])]);

  const io = new Server(httpServer, {
    path: "/realtime",
    serveClient: false,
    // Same-origin only. Browsers always send Origin on WebSocket handshakes.
    allowRequest: (req, cb) => {
      const origin = req.headers.origin;
      cb(null, !env.isProd || !origin || allowedOrigins.has(origin));
    },
    pingInterval: 20_000,
    pingTimeout: 20_000,
    connectionStateRecovery: { maxDisconnectionDuration: 0 },
  });

  io.use(async (socket, next) => {
    try {
      const headers = new Headers();
      for (const [k, v] of Object.entries(socket.request.headers)) {
        if (typeof v === "string") headers.set(k, v);
        else if (Array.isArray(v)) headers.set(k, v.join(", "));
      }
      const session = await getSessionFromHeaders(headers);
      if (!session) return next(new Error("unauthorized"));
      const user = await loadSocketUser(db, session.user.id, session.user.image ?? null);
      if (!user) return next(new Error("unauthorized"));
      socket.data.user = user;
      next();
    } catch (e) {
      console.error("[realtime] auth failed", e);
      next(new Error("unauthorized"));
    }
  });

  const hub = new RealtimeHub(io as never, db);
  g.__roomoraHub = hub;
  io.on("connection", (socket) => hub.onConnection(socket as never));
  await hub.start();
  return { io, hub };
}
