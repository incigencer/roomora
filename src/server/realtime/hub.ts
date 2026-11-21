import type { Server, Socket } from "socket.io";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Database } from "../db";
import {
  chatMessages,
  groupTimers,
  moderationActions,
  personalTimers,
  profiles,
  user as userTable,
  userBlocks,
  userPreferences,
} from "../db/schema";
import { canControlTimer, canModerate, getMembership, getRoom, isBanned, joinRoom as joinRoomDb, touchVisit } from "../rooms";
import { closeSegment, closeStaleGroupSegments, heartbeatGroupSegments, recordCompletedSessions, syncSegment } from "../focus";
import { listTasks } from "../tasks";
import {
  advance,
  applyCommand,
  DEFAULT_CONFIG,
  initialState,
  isFocusing,
  MAX_STOPWATCH_MS,
  phaseEndsAt,
  sanitizeConfig,
  TimerCommandError,
  type PhaseCompletedEvent,
  type TimerCommand,
  type TimerConfig,
  type TimerState,
} from "@/lib/timer/engine";
import {
  CHAT_MAX_LENGTH,
  REPLY_PREVIEW_LENGTH,
  type ChatMessageDTO,
  type ChatReplyRef,
  type ClientToServerEvents,
  type PresenceEntry,
  type PresenceStatus,
  type PublicUser,
  type RoomRole,
  type RoomSnapshot,
  type ServerToClientEvents,
  type TaskVisibility,
  type TimerSnapshot,
} from "@/lib/realtime/types";
import { KeyedMutex, SlidingWindowLimiter } from "./utils";

export interface SocketUser extends PublicUser {
  followGroupTimer: boolean;
  taskVisibility: TaskVisibility;
}

type IO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, { user: SocketUser }>;
type IOSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, { user: SocketUser }>;

interface LiveMember {
  sockets: Set<string>;
  awaySockets: Set<string>;
  role: RoomRole;
}

interface LiveRoom {
  members: Map<string, LiveMember>;
}

const HEARTBEAT_MS = 60_000;
const CHAT_HISTORY = 60;

export class HubError extends Error {}

export class RealtimeHub {
  private live = new Map<string, LiveRoom>();
  private users = new Map<string, SocketUser>();
  private userSockets = new Map<string, Set<string>>();
  private personalCache = new Map<string, TimerSnapshot>();
  private taskCache = new Map<string, { done: number; total: number; items: { id: string; title: string; done: boolean }[] }>();
  private timeouts = new Map<string, NodeJS.Timeout>();
  private mutex = new KeyedMutex();
  private chatLimiter = new SlidingWindowLimiter(5, 10_000);
  private chatBurstLimiter = new SlidingWindowLimiter(30, 5 * 60_000);
  private lastMessage = new Map<string, { body: string; at: number }>();
  private heartbeat?: NodeJS.Timeout;

  constructor(
    private io: IO,
    private db: Database,
  ) {}

  /* ─────────────────────────── lifecycle ─────────────────────────── */

  async start() {
    await closeStaleGroupSegments(this.db);
    // Re-arm every running timer so phase boundaries are processed even with nobody online.
    const groups = await this.db.select().from(groupTimers);
    for (const g of groups) if (g.state.status === "running") await this.tickGroup(g.roomId).catch(logError);
    const personals = await this.db.select().from(personalTimers);
    for (const p of personals) if (p.state.status === "running") await this.tickPersonal(p.userId).catch(logError);

    this.heartbeat = setInterval(() => {
      const pairs: { userId: string; roomId: string }[] = [];
      for (const [roomId, room] of this.live) for (const userId of room.members.keys()) pairs.push({ userId, roomId });
      heartbeatGroupSegments(this.db, pairs, Date.now()).catch(logError);
    }, HEARTBEAT_MS);
  }

  stop() {
    clearInterval(this.heartbeat);
    for (const t of this.timeouts.values()) clearTimeout(t);
  }

  /* ─────────────────────────── connections ─────────────────────────── */

  onConnection(socket: IOSocket) {
    const user = socket.data.user;
    this.users.set(user.id, user);
    if (!this.userSockets.has(user.id)) this.userSockets.set(user.id, new Set());
    this.userSockets.get(user.id)!.add(socket.id);
    socket.join(`user:${user.id}`);

    const handle =
      <P, T>(fn: (p: P) => Promise<T>) =>
      async (p: P, ack?: (r: { ok: true; data: T } | { ok: false; error: string }) => void) => {
        try {
          const data = await fn(p);
          ack?.({ ok: true, data });
        } catch (e) {
          if (!(e instanceof HubError || e instanceof TimerCommandError)) logError(e);
          ack?.({ ok: false, error: e instanceof HubError || e instanceof TimerCommandError ? e.message : "Something went wrong." });
        }
      };

    socket.on("time:sync", (ack) => typeof ack === "function" && ack(Date.now()));
    socket.on("room:join", handle((p: { roomId: string }) => this.joinRoom(socket, String(p?.roomId ?? ""))));
    socket.on("room:leave", (p) => void this.leaveRoom(socket, String(p?.roomId ?? "")).catch(logError));
    socket.on("presence:away", (p) => void this.setAway(socket, Boolean(p?.away)).catch(logError));
    socket.on(
      "group:command",
      handle((p: { roomId: string; command: TimerCommand }) => this.groupCommand(socket, String(p?.roomId ?? ""), p?.command)),
    );
    socket.on("personal:get", (ack) => void handle(() => this.getPersonal(user.id))(undefined, ack));
    socket.on("personal:command", handle((p: { command: TimerCommand }) => this.personalCommand(user.id, p?.command)));
    socket.on(
      "chat:send",
      handle((p: { roomId: string; body: string; replyToId?: string | null }) =>
        this.sendChat(socket, String(p?.roomId ?? ""), p?.body, typeof p?.replyToId === "string" ? p.replyToId.slice(0, 64) : null),
      ),
    );
    socket.on(
      "chat:delete",
      handle(async (p: { roomId: string; messageId: string }) => {
        await this.deleteChat(user.id, String(p?.roomId ?? ""), String(p?.messageId ?? ""));
        return undefined;
      }),
    );
    socket.on("disconnecting", () => {
      for (const r of socket.rooms) if (r.startsWith("room:")) void this.leaveRoom(socket, r.slice(5)).catch(logError);
    });
    socket.on("disconnect", () => {
      const set = this.userSockets.get(user.id);
      set?.delete(socket.id);
      if (set && set.size === 0) {
        this.userSockets.delete(user.id);
        this.users.delete(user.id);
        this.taskCache.delete(user.id);
      }
    });
  }

  /* ─────────────────────────── rooms & presence ─────────────────────────── */

  private async joinRoom(socket: IOSocket, roomId: string): Promise<RoomSnapshot> {
    const user = socket.data.user;
    const room = await getRoom(this.db, roomId);
    if (!room) throw new HubError("Room not found.");
    if (await isBanned(this.db, roomId, user.id)) throw new HubError("You can't join this room.");
    let membership = await getMembership(this.db, roomId, user.id);
    if (!membership) {
      if (room.visibility !== "public") throw new HubError("Room not found.");
      membership = (await joinRoomDb(this.db, roomId, user.id)).membership;
    }

    let live = this.live.get(roomId);
    const alreadyPresent = live?.members.has(user.id) ?? false;
    if (!alreadyPresent && room.maxParticipants && (live?.members.size ?? 0) >= room.maxParticipants) {
      throw new HubError("This room is full right now.");
    }
    if (!live) {
      live = { members: new Map() };
      this.live.set(roomId, live);
    }
    let member = live.members.get(user.id);
    if (!member) {
      member = { sockets: new Set(), awaySockets: new Set(), role: membership.role };
      live.members.set(user.id, member);
    }
    member.role = membership.role;
    member.sockets.add(socket.id);
    socket.join(`room:${roomId}`);

    const timer = await this.tickGroup(roomId);
    if (!alreadyPresent) {
      await touchVisit(this.db, roomId, user.id);
      if (user.followGroupTimer && isFocusing(timer.state)) {
        await syncSegment(this.db, { userId: user.id, source: "group", roomId }, timer.state, timer.config, Date.now());
      }
    }

    await this.broadcastPresence(user.id, [roomId]);

    const presence = await Promise.all([...live.members.keys()].map((uid) => this.presenceEntry(roomId, uid)));
    const blocked = await this.blockedIds(user.id);
    return {
      roomId,
      timer,
      presence: presence.filter((p): p is PresenceEntry => p !== null),
      messages: await this.recentMessages(roomId),
      me: {
        role: membership.role,
        canControlTimer: canControlTimer(room, membership),
        canModerate: canModerate(membership),
        mutedUntil: membership.mutedUntil?.getTime() ?? null,
      },
      blockedUserIds: blocked,
      serverNow: Date.now(),
    };
  }

  private async leaveRoom(socket: IOSocket, roomId: string) {
    socket.leave(`room:${roomId}`);
    const live = this.live.get(roomId);
    const userId = socket.data.user.id;
    const member = live?.members.get(userId);
    if (!live || !member) return;
    member.sockets.delete(socket.id);
    member.awaySockets.delete(socket.id);
    if (member.sockets.size > 0) {
      await this.broadcastPresence(userId, [roomId]);
      return;
    }
    live.members.delete(userId);
    if (live.members.size === 0) this.live.delete(roomId);
    await closeSegment(this.db, { userId, source: "group", roomId }, Date.now());
    this.io.to(`room:${roomId}`).emit("presence:leave", { roomId, userId });
  }

  private async setAway(socket: IOSocket, away: boolean) {
    const userId = socket.data.user.id;
    const rooms: string[] = [];
    for (const [roomId, live] of this.live) {
      const m = live.members.get(userId);
      if (!m || !m.sockets.has(socket.id)) continue;
      if (away) m.awaySockets.add(socket.id);
      else m.awaySockets.delete(socket.id);
      rooms.push(roomId);
    }
    if (rooms.length) await this.broadcastPresence(userId, rooms);
  }

  private roomsOf(userId: string): string[] {
    const out: string[] = [];
    for (const [roomId, live] of this.live) if (live.members.has(userId)) out.push(roomId);
    return out;
  }

  private async presenceEntry(roomId: string, userId: string): Promise<PresenceEntry | null> {
    const user = this.users.get(userId);
    const member = this.live.get(roomId)?.members.get(userId);
    if (!user || !member) return null;
    // Read-only: never takes the personal-timer lock (this runs inside timer mutations).
    const personal = this.personalCache.get(userId) ?? (await this.loadPersonal(userId));
    const group = await this.loadGroup(roomId);
    if (!group) return null;

    const p = personal.state;
    let status: PresenceStatus = "idle";
    if (p.status === "running") status = p.phase === "focus" ? "focusing" : "break";
    else if (user.followGroupTimer && group.state.status === "running") status = group.state.phase === "focus" ? "focusing" : "break";
    if (member.awaySockets.size > 0 && member.awaySockets.size === member.sockets.size && status !== "focusing") status = "away";

    let progress: PresenceEntry["progress"] = null;
    let tasks: PresenceEntry["tasks"] = null;
    if (user.taskVisibility !== "private") {
      const t = await this.taskSummary(userId);
      progress = { done: t.done, total: t.total };
      if (user.taskVisibility === "tasks") tasks = t.items;
    }

    return {
      id: user.id,
      displayName: user.displayName,
      username: user.username,
      avatarColor: user.avatarColor,
      image: user.image,
      role: member.role,
      status,
      personal:
        p.status === "idle" && p.elapsedMs === 0
          ? null
          : { status: p.status, phase: p.phase, endsAt: phaseEndsAt(p, personal.config) },
      progress,
      tasks,
    };
  }

  private async broadcastPresence(userId: string, roomIds = this.roomsOf(userId)) {
    for (const roomId of roomIds) {
      const entry = await this.presenceEntry(roomId, userId);
      if (entry) this.io.to(`room:${roomId}`).emit("presence:update", { roomId, entry });
    }
  }

  private async taskSummary(userId: string) {
    let s = this.taskCache.get(userId);
    if (!s) {
      const list = await listTasks(this.db, userId);
      s = {
        done: list.filter((t) => t.done).length,
        total: list.length,
        items: list.slice(0, 30).map((t) => ({ id: t.id, title: t.title, done: t.done })),
      };
      this.taskCache.set(userId, s);
    }
    return s;
  }

  /* ─────────────────────────── group timer ─────────────────────────── */

  private async loadGroup(roomId: string): Promise<TimerSnapshot | null> {
    const [row] = await this.db.select().from(groupTimers).where(eq(groupTimers.roomId, roomId)).limit(1);
    if (!row) return null;
    return { config: sanitizeConfig(row.config), state: row.state };
  }

  /** Advances the group timer to now (persisting any passed phase boundaries) and returns it. */
  tickGroup(roomId: string) {
    return this.mutateGroup(roomId, null, (s, now) => ({ ...advance(s.state, s.config, now), config: s.config }));
  }

  private async groupCommand(socket: IOSocket, roomId: string, command: TimerCommand | undefined): Promise<TimerSnapshot> {
    const cmd = validateCommand(command);
    const userId = socket.data.user.id;
    const room = await getRoom(this.db, roomId);
    const membership = room ? await getMembership(this.db, roomId, userId) : null;
    if (!room || !membership) throw new HubError("Room not found.");
    if (!canControlTimer(room, membership)) throw new HubError("Only the room owner or moderators can control the group timer.");
    return this.mutateGroup(roomId, userId, (s, now) => applyCommand(s.state, s.config, cmd, now));
  }

  private mutateGroup(
    roomId: string,
    actorId: string | null,
    fn: (s: TimerSnapshot, now: number) => { state: TimerState; config: TimerConfig; events: PhaseCompletedEvent[] },
  ): Promise<TimerSnapshot> {
    // Commands for one room are serialized, so simultaneous control requests apply in order.
    return this.mutex.run(`g:${roomId}`, async () => {
      const current = await this.loadGroup(roomId);
      if (!current) throw new HubError("Room timer not found.");
      const now = Date.now();
      const result = fn(current, now);
      const changed = result.state.version !== current.state.version || result.events.length > 0;
      const next: TimerSnapshot = { state: result.state, config: result.config };
      if (!changed) {
        this.scheduleGroup(roomId, next);
        return next;
      }

      await this.db
        .update(groupTimers)
        .set({ state: next.state, config: next.config, updatedBy: actorId })
        .where(eq(groupTimers.roomId, roomId));

      // Focus accounting for everyone currently in the room.
      const present = [...(this.live.get(roomId)?.members.keys() ?? [])];
      const following = present.filter((uid) => this.users.get(uid)?.followGroupTimer);
      await recordCompletedSessions(this.db, following, "group", roomId, result.events);
      for (const uid of following) {
        await syncSegment(this.db, { userId: uid, source: "group", roomId }, next.state, next.config, now);
      }

      this.scheduleGroup(roomId, next);
      this.io.to(`room:${roomId}`).emit("group:state", { roomId, timer: next, by: actorId, serverNow: Date.now() });
      for (const e of result.events) this.io.to(`room:${roomId}`).emit("phase:completed", { scope: "group", roomId, phase: e.phase });
      for (const uid of present) await this.broadcastPresence(uid, [roomId]);
      return next;
    });
  }

  private scheduleGroup(roomId: string, snap: TimerSnapshot) {
    this.schedule(`g:${roomId}`, snap, () => void this.tickGroup(roomId).catch(logError));
  }

  /* ─────────────────────────── personal timer ─────────────────────────── */

  private async loadPersonal(userId: string): Promise<TimerSnapshot> {
    const [row] = await this.db.select().from(personalTimers).where(eq(personalTimers.userId, userId)).limit(1);
    if (row) return { config: sanitizeConfig(row.config), state: row.state };
    const snap = { config: { ...DEFAULT_CONFIG }, state: initialState() };
    await this.db.insert(personalTimers).values({ userId, ...snap }).onConflictDoNothing();
    return snap;
  }

  async getPersonal(userId: string): Promise<TimerSnapshot> {
    const cached = this.personalCache.get(userId);
    if (cached && !(cached.state.status === "running" && (phaseEndsAt(cached.state, cached.config) ?? Infinity) <= Date.now())) {
      return cached;
    }
    return this.tickPersonal(userId);
  }

  tickPersonal(userId: string) {
    return this.mutatePersonal(userId, (s, now) => ({ ...advance(s.state, s.config, now), config: s.config }));
  }

  private personalCommand(userId: string, command: TimerCommand | undefined) {
    const cmd = validateCommand(command);
    return this.mutatePersonal(userId, (s, now) => applyCommand(s.state, s.config, cmd, now));
  }

  private mutatePersonal(
    userId: string,
    fn: (s: TimerSnapshot, now: number) => { state: TimerState; config: TimerConfig; events: PhaseCompletedEvent[] },
  ): Promise<TimerSnapshot> {
    return this.mutex.run(`p:${userId}`, async () => {
      const current = await this.loadPersonal(userId);
      const now = Date.now();
      const result = fn(current, now);
      const next: TimerSnapshot = { state: result.state, config: result.config };
      const changed = result.state.version !== current.state.version || result.events.length > 0;
      this.personalCache.set(userId, next);
      if (!changed) {
        this.schedulePersonal(userId, next);
        return next;
      }
      await this.db.update(personalTimers).set({ state: next.state, config: next.config }).where(eq(personalTimers.userId, userId));
      await recordCompletedSessions(this.db, [userId], "personal", null, result.events);
      await syncSegment(this.db, { userId, source: "personal", roomId: null }, next.state, next.config, now);

      this.schedulePersonal(userId, next);
      this.io.to(`user:${userId}`).emit("personal:state", { timer: next, serverNow: Date.now() });
      for (const e of result.events) this.io.to(`user:${userId}`).emit("phase:completed", { scope: "personal", phase: e.phase });
      await this.broadcastPresence(userId);
      return next;
    });
  }

  private schedulePersonal(userId: string, snap: TimerSnapshot) {
    this.schedule(`p:${userId}`, snap, () => void this.tickPersonal(userId).catch(logError));
  }

  private schedule(key: string, snap: TimerSnapshot, fire: () => void) {
    clearTimeout(this.timeouts.get(key));
    this.timeouts.delete(key);
    const { state, config } = snap;
    if (state.status !== "running" || state.phaseStartedAt === null) return;
    const end = phaseEndsAt(state, config) ?? state.phaseStartedAt + (MAX_STOPWATCH_MS - state.elapsedMs);
    const delay = Math.min(Math.max(0, end - Date.now()) + 20, 2 ** 31 - 1);
    this.timeouts.set(key, setTimeout(fire, delay));
  }

  /* ─────────────────────────── chat ─────────────────────────── */

  private async recentMessages(roomId: string): Promise<ChatMessageDTO[]> {
    const rows = await this.db
      .select({ m: chatMessages, p: profiles, image: userTable.image })
      .from(chatMessages)
      .innerJoin(profiles, eq(profiles.userId, chatMessages.userId))
      .innerJoin(userTable, eq(userTable.id, chatMessages.userId))
      .where(and(eq(chatMessages.roomId, roomId), isNull(chatMessages.deletedAt)))
      .orderBy(desc(chatMessages.createdAt))
      .limit(CHAT_HISTORY);
    const refs = await this.replyRefs(roomId, rows.map(({ m }) => m.replyToId).filter((x): x is string => !!x));
    return rows.reverse().map(({ m, p, image }) => toMessageDTO(m, p, image, m.replyToId ? (refs.get(m.replyToId) ?? null) : null));
  }

  /** Previews of the originals that replies point to (same room only). Deleted originals keep a null body. */
  private async replyRefs(roomId: string, ids: string[]): Promise<Map<string, ChatReplyRef>> {
    const out = new Map<string, ChatReplyRef>();
    if (ids.length === 0) return out;
    const rows = await this.db
      .select({ id: chatMessages.id, body: chatMessages.body, deletedAt: chatMessages.deletedAt, userId: chatMessages.userId, name: profiles.displayName })
      .from(chatMessages)
      .innerJoin(profiles, eq(profiles.userId, chatMessages.userId))
      .where(and(eq(chatMessages.roomId, roomId), inArray(chatMessages.id, [...new Set(ids)])));
    for (const r of rows) {
      out.set(r.id, { id: r.id, body: r.deletedAt ? null : r.body.slice(0, REPLY_PREVIEW_LENGTH), author: { id: r.userId, displayName: r.name } });
    }
    return out;
  }

  private async sendChat(socket: IOSocket, roomId: string, rawBody: unknown, replyToId: string | null): Promise<ChatMessageDTO> {
    const user = socket.data.user;
    if (!socket.rooms.has(`room:${roomId}`)) throw new HubError("Join the room to chat.");
    const body = typeof rawBody === "string" ? rawBody.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "";
    if (!body) throw new HubError("Message is empty.");
    if (body.length > CHAT_MAX_LENGTH) throw new HubError(`Messages can be up to ${CHAT_MAX_LENGTH} characters.`);

    const membership = await getMembership(this.db, roomId, user.id);
    if (!membership) throw new HubError("You are no longer a member of this room.");
    if (membership.mutedUntil && membership.mutedUntil.getTime() > Date.now()) {
      throw new HubError("You've been muted in this room for a while.");
    }
    const now = Date.now();
    if (!this.chatLimiter.hit(user.id, now) || !this.chatBurstLimiter.hit(user.id, now)) {
      throw new HubError("You're sending messages too quickly. Take a breath and try again.");
    }
    let replyTo: ChatReplyRef | null = null;
    if (replyToId) {
      replyTo = (await this.replyRefs(roomId, [replyToId])).get(replyToId) ?? null;
      if (!replyTo || replyTo.body === null) throw new HubError("The message you're replying to is no longer available.");
    }
    const last = this.lastMessage.get(`${user.id}:${roomId}`);
    if (last && last.body === body && now - last.at < 30_000) throw new HubError("You just sent that message.");
    this.lastMessage.set(`${user.id}:${roomId}`, { body, at: now });

    const [m] = await this.db.insert(chatMessages).values({ roomId, userId: user.id, body, replyToId: replyTo?.id ?? null }).returning();
    const dto: ChatMessageDTO = {
      id: m.id,
      roomId,
      body: m.body,
      createdAt: m.createdAt.getTime(),
      author: { id: user.id, displayName: user.displayName, username: user.username, avatarColor: user.avatarColor, image: user.image },
      replyTo,
    };
    this.io.to(`room:${roomId}`).emit("chat:message", dto);
    return dto;
  }

  private async deleteChat(actorId: string, roomId: string, messageId: string) {
    const [m] = await this.db
      .select()
      .from(chatMessages)
      .where(and(eq(chatMessages.id, messageId), eq(chatMessages.roomId, roomId)))
      .limit(1);
    if (!m || m.deletedAt) return;
    const membership = await getMembership(this.db, roomId, actorId);
    const isAuthor = m.userId === actorId;
    if (!isAuthor && !canModerate(membership)) throw new HubError("You can't delete this message.");
    await this.db.update(chatMessages).set({ deletedAt: new Date(), deletedBy: actorId }).where(eq(chatMessages.id, messageId));
    if (!isAuthor) {
      await this.db.insert(moderationActions).values({ roomId, actorId, targetUserId: m.userId, action: "delete_message", meta: { messageId } });
    }
    this.io.to(`room:${roomId}`).emit("chat:deleted", { roomId, messageId });
  }

  private async blockedIds(userId: string) {
    const rows = await this.db.select({ id: userBlocks.blockedId }).from(userBlocks).where(eq(userBlocks.blockerId, userId));
    return rows.map((r) => r.id);
  }

  /* ─────────────────────────── hooks for server actions ─────────────────────────── */

  /** Number of distinct users currently present in each room. */
  onlineCounts(roomIds: string[]): Record<string, number> {
    return Object.fromEntries(roomIds.map((id) => [id, this.live.get(id)?.members.size ?? 0]));
  }

  /** Present users (public info only) for a room, e.g. for dashboard cards. */
  presentUsers(roomId: string): PublicUser[] {
    const out: PublicUser[] = [];
    for (const uid of this.live.get(roomId)?.members.keys() ?? []) {
      const u = this.users.get(uid);
      if (u) out.push({ id: u.id, displayName: u.displayName, username: u.username, avatarColor: u.avatarColor, image: u.image });
    }
    return out;
  }

  async onTasksChanged(userId: string) {
    this.taskCache.delete(userId);
    if (this.users.get(userId)?.taskVisibility !== "private") await this.broadcastPresence(userId);
  }

  async onProfileChanged(userId: string) {
    if (!this.users.has(userId)) return;
    const fresh = await loadSocketUser(this.db, userId, this.users.get(userId)!.image);
    if (!fresh) return;
    this.users.set(userId, fresh);
    for (const sid of this.userSockets.get(userId) ?? []) {
      const s = this.io.sockets.sockets.get(sid);
      if (s) s.data.user = fresh;
    }
    this.taskCache.delete(userId);
    // Following the group timer may have been toggled: re-sync group segments.
    for (const roomId of this.roomsOf(userId)) {
      const g = await this.loadGroup(roomId);
      if (g) await syncSegment(this.db, { userId, source: "group", roomId }, g.state, g.config, Date.now(), { active: fresh.followGroupTimer });
    }
    await this.broadcastPresence(userId);
  }

  /** Tells each user's open tabs that friends, invitations or notifications changed. */
  onSocialChanged(userIds: string[]) {
    for (const uid of new Set(userIds)) this.io.to(`user:${uid}`).emit("social:changed");
  }

  async onBlocksChanged(userId: string) {
    this.io.to(`user:${userId}`).emit("blocks:update", { blockedUserIds: await this.blockedIds(userId) });
  }

  async onRoomUpdated(roomId: string) {
    this.io.to(`room:${roomId}`).emit("room:updated", { roomId });
    const room = await getRoom(this.db, roomId);
    if (!room) return;
    for (const uid of this.live.get(roomId)?.members.keys() ?? []) await this.onMemberChanged(roomId, uid);
  }

  async onMemberChanged(roomId: string, userId: string) {
    const room = await getRoom(this.db, roomId);
    const m = await getMembership(this.db, roomId, userId);
    if (!room || !m) return;
    const live = this.live.get(roomId)?.members.get(userId);
    if (live) live.role = m.role;
    for (const sid of live?.sockets ?? []) {
      this.io.to(sid).emit("room:role", {
        roomId,
        role: m.role,
        canControlTimer: canControlTimer(room, m),
        canModerate: canModerate(m),
        mutedUntil: m.mutedUntil?.getTime() ?? null,
      });
    }
    await this.broadcastPresence(userId, [roomId]);
  }

  /** Forcibly removes a user from a live room (kick, ban, or room deletion). */
  async removeFromRoom(roomId: string, userId: string, reason: "kicked" | "banned" | "deleted") {
    const member = this.live.get(roomId)?.members.get(userId);
    for (const sid of [...(member?.sockets ?? [])]) {
      const s = this.io.sockets.sockets.get(sid);
      s?.emit("room:removed", { roomId, reason });
      if (s) await this.leaveRoom(s, roomId);
    }
  }

  async onRoomDeleted(roomId: string) {
    for (const uid of [...(this.live.get(roomId)?.members.keys() ?? [])]) await this.removeFromRoom(roomId, uid, "deleted");
    clearTimeout(this.timeouts.get(`g:${roomId}`));
  }
}

/* ─────────────────────────── helpers ─────────────────────────── */

const COMMANDS = new Set(["start", "pause", "resume", "reset", "skip", "configure"]);

function validateCommand(command: TimerCommand | undefined): TimerCommand {
  if (!command || typeof command !== "object" || !COMMANDS.has(command.type)) throw new HubError("Unknown timer command.");
  if (command.type === "configure") return { type: "configure", config: sanitizeConfig(command.config) };
  return { type: command.type } as TimerCommand;
}

function toMessageDTO(
  m: typeof chatMessages.$inferSelect,
  p: typeof profiles.$inferSelect,
  image: string | null,
  replyTo: ChatReplyRef | null,
): ChatMessageDTO {
  return {
    id: m.id,
    roomId: m.roomId,
    body: m.body,
    createdAt: m.createdAt.getTime(),
    author: { id: p.userId, displayName: p.displayName, username: p.username, avatarColor: p.avatarColor, image },
    // A reply whose original is outside this room or gone entirely still shows as "unavailable".
    replyTo: m.replyToId ? (replyTo ?? { id: m.replyToId, body: null, author: { id: "", displayName: "" } }) : null,
  };
}

export async function loadSocketUser(db: Database, userId: string, image: string | null): Promise<SocketUser | null> {
  const [row] = await db
    .select({ p: profiles, prefs: userPreferences })
    .from(profiles)
    .leftJoin(userPreferences, eq(userPreferences.userId, profiles.userId))
    .where(eq(profiles.userId, userId))
    .limit(1);
  if (!row) return null;
  return {
    id: userId,
    displayName: row.p.displayName,
    username: row.p.username,
    avatarColor: row.p.avatarColor,
    image,
    followGroupTimer: row.prefs?.followGroupTimer ?? true,
    taskVisibility: row.prefs?.taskVisibility ?? "private",
  };
}

function logError(e: unknown) {
  console.error("[realtime]", e);
}
