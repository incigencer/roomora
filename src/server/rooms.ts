import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import type { Database } from "./db";
import { groupTimers, roomBans, roomInvites, roomMembers, rooms, type RoomRole, type RoomVisibility } from "./db/schema";
import { initialState, sanitizeConfig, type TimerConfig } from "@/lib/timer/engine";
import { SUBJECT_IDS, ROOM_THEME_IDS } from "@/lib/rooms";

export class AccessError extends Error {
  constructor(
    message: string,
    public code: "not_found" | "forbidden" | "banned" | "invalid_invite" | "full" = "forbidden",
  ) {
    super(message);
  }
}

export type Room = typeof rooms.$inferSelect;
export type Membership = typeof roomMembers.$inferSelect;

export function canControlTimer(room: Pick<Room, "membersCanControlTimer">, m: Pick<Membership, "role"> | null) {
  if (!m) return false;
  return m.role === "owner" || m.role === "moderator" || room.membersCanControlTimer;
}

export function canModerate(m: Pick<Membership, "role"> | null) {
  return m?.role === "owner" || m?.role === "moderator";
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function getRoom(db: Database, roomId: string): Promise<Room | null> {
  if (!/^[0-9a-f-]{36}$/i.test(roomId)) return null;
  const [room] = await db.select().from(rooms).where(and(eq(rooms.id, roomId), isNull(rooms.archivedAt))).limit(1);
  return room ?? null;
}

export async function getMembership(db: Database, roomId: string, userId: string): Promise<Membership | null> {
  const [m] = await db
    .select()
    .from(roomMembers)
    .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)))
    .limit(1);
  return m ?? null;
}

export async function isBanned(db: Database, roomId: string, userId: string) {
  const rows = await db
    .select({ u: roomBans.userId })
    .from(roomBans)
    .where(and(eq(roomBans.roomId, roomId), eq(roomBans.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

/** Room metadata a non-member may see (only for rooms they could join). */
export async function getRoomPreview(db: Database, roomId: string, userId: string) {
  const room = await getRoom(db, roomId);
  if (!room) throw new AccessError("Room not found", "not_found");
  const membership = await getMembership(db, roomId, userId);
  if (await isBanned(db, roomId, userId)) throw new AccessError("You can't join this room.", "banned");
  // Private and unlisted rooms are invisible to non-members without an invite: answer "not found"
  // so room IDs can't be probed.
  if (!membership && room.visibility !== "public") throw new AccessError("Room not found", "not_found");
  return { room, membership };
}

export interface CreateRoomInput {
  name: string;
  description?: string | null;
  subject?: string;
  visibility: RoomVisibility;
  maxParticipants?: number | null;
  membersCanControlTimer?: boolean;
  theme?: string;
  timer?: Partial<TimerConfig>;
}

export function normalizeRoomInput(input: CreateRoomInput) {
  const name = input.name.trim().slice(0, 60);
  if (name.length < 2) throw new AccessError("Room name must be at least 2 characters.");
  const visibility: RoomVisibility = ["public", "unlisted", "private"].includes(input.visibility) ? input.visibility : "public";
  const subject = SUBJECT_IDS.includes(input.subject ?? "") ? input.subject! : "general";
  const theme = ROOM_THEME_IDS.includes(input.theme ?? "") ? input.theme! : "lavender";
  const max = input.maxParticipants ? Math.round(Number(input.maxParticipants)) : null;
  return {
    name,
    description: input.description?.trim().slice(0, 280) || null,
    subject,
    visibility,
    maxParticipants: max && max >= 2 && max <= 100 ? max : null,
    membersCanControlTimer: Boolean(input.membersCanControlTimer),
    theme,
  };
}

export async function createRoom(db: Database, ownerId: string, input: CreateRoomInput): Promise<Room> {
  const values = normalizeRoomInput(input);
  return db.transaction(async (tx) => {
    const [room] = await tx.insert(rooms).values({ ...values, ownerId }).returning();
    await tx.insert(roomMembers).values({ roomId: room.id, userId: ownerId, role: "owner" });
    const config = sanitizeConfig({ ...input.timer, autoStartFocus: input.timer?.autoStartFocus ?? true });
    await tx.insert(groupTimers).values({ roomId: room.id, config, state: initialState() });
    return room;
  });
}

export async function updateRoom(db: Database, roomId: string, actorId: string, input: CreateRoomInput) {
  const m = await getMembership(db, roomId, actorId);
  if (m?.role !== "owner") throw new AccessError("Only the room owner can change room settings.");
  const values = normalizeRoomInput(input);
  const [room] = await db.update(rooms).set(values).where(eq(rooms.id, roomId)).returning();
  return room;
}

export async function archiveRoom(db: Database, roomId: string, actorId: string) {
  const m = await getMembership(db, roomId, actorId);
  if (m?.role !== "owner") throw new AccessError("Only the room owner can delete the room.");
  await db.update(rooms).set({ archivedAt: new Date() }).where(eq(rooms.id, roomId));
}

/** Joins a room as a member. Public rooms are open; unlisted/private rooms require an invite. */
export async function joinRoom(
  db: Database,
  roomId: string,
  userId: string,
  opts: { inviteToken?: string } = {},
): Promise<{ room: Room; membership: Membership }> {
  const room = await getRoom(db, roomId);
  if (!room) throw new AccessError("Room not found", "not_found");
  if (await isBanned(db, roomId, userId)) throw new AccessError("You can't join this room.", "banned");

  const existing = await getMembership(db, roomId, userId);
  if (existing) return { room, membership: existing };

  if (room.visibility !== "public") {
    if (!opts.inviteToken) throw new AccessError("Room not found", "not_found");
    await consumeInvite(db, roomId, opts.inviteToken);
  }

  const [membership] = await db
    .insert(roomMembers)
    .values({ roomId, userId, role: "member" })
    .onConflictDoNothing()
    .returning();
  return { room, membership: membership ?? (await getMembership(db, roomId, userId))! };
}

export async function leaveRoom(db: Database, roomId: string, userId: string) {
  const m = await getMembership(db, roomId, userId);
  if (!m) return;
  if (m.role === "owner") throw new AccessError("Owners can't leave their own room. Delete it instead.");
  await db.delete(roomMembers).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)));
}

/* ─────────────── Invitations ─────────────── */

export async function createInvite(
  db: Database,
  roomId: string,
  actorId: string,
  opts: { expiresInHours?: number | null; maxUses?: number | null } = {},
) {
  const m = await getMembership(db, roomId, actorId);
  const room = await getRoom(db, roomId);
  if (!room || !m) throw new AccessError("Room not found", "not_found");
  // Anyone in a public room may share it; private/unlisted invites are for owners and moderators.
  if (room.visibility !== "public" && !canModerate(m)) throw new AccessError("Only moderators can create invites.");
  const token = randomBytes(24).toString("base64url");
  const hours = opts.expiresInHours ?? 24 * 7;
  const [invite] = await db
    .insert(roomInvites)
    .values({
      roomId,
      tokenHash: hashToken(token),
      createdBy: actorId,
      expiresAt: hours ? new Date(Date.now() + hours * 3600_000) : null,
      maxUses: opts.maxUses ?? null,
    })
    .returning();
  return { invite, token };
}

export async function listInvites(db: Database, roomId: string, actorId: string) {
  const m = await getMembership(db, roomId, actorId);
  if (!canModerate(m)) throw new AccessError("Only moderators can manage invites.");
  return db
    .select()
    .from(roomInvites)
    .where(and(eq(roomInvites.roomId, roomId), isNull(roomInvites.revokedAt)))
    .orderBy(desc(roomInvites.createdAt));
}

export async function revokeInvite(db: Database, inviteId: string, actorId: string) {
  const [inv] = await db.select().from(roomInvites).where(eq(roomInvites.id, inviteId)).limit(1);
  if (!inv) throw new AccessError("Invite not found", "not_found");
  const m = await getMembership(db, inv.roomId, actorId);
  if (!canModerate(m) && inv.createdBy !== actorId) throw new AccessError("You can't revoke this invite.");
  await db.update(roomInvites).set({ revokedAt: new Date() }).where(eq(roomInvites.id, inviteId));
}

/** Looks up a live invite by its raw token (no side effects). */
export async function resolveInvite(db: Database, token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [inv] = await db.select().from(roomInvites).where(eq(roomInvites.tokenHash, hashToken(token))).limit(1);
  if (!inv || inv.revokedAt) return null;
  if (inv.expiresAt && inv.expiresAt.getTime() < Date.now()) return null;
  if (inv.maxUses !== null && inv.useCount >= inv.maxUses) return null;
  const room = await getRoom(db, inv.roomId);
  if (!room) return null;
  return { invite: inv, room };
}

async function consumeInvite(db: Database, roomId: string, token: string) {
  const resolved = await resolveInvite(db, token);
  if (!resolved || resolved.room.id !== roomId) throw new AccessError("This invitation link is invalid or has expired.", "invalid_invite");
  // Atomic increment that also re-checks the use limit, so concurrent joins can't exceed it.
  const updated = await db
    .update(roomInvites)
    .set({ useCount: sql`${roomInvites.useCount} + 1` })
    .where(
      and(
        eq(roomInvites.id, resolved.invite.id),
        isNull(roomInvites.revokedAt),
        or(isNull(roomInvites.maxUses), sql`${roomInvites.useCount} < ${roomInvites.maxUses}`),
      ),
    )
    .returning({ id: roomInvites.id });
  if (updated.length === 0) throw new AccessError("This invitation link is invalid or has expired.", "invalid_invite");
}

/* ─────────────── Listings ─────────────── */

export async function listMyRooms(db: Database, userId: string) {
  return db
    .select({ room: rooms, role: roomMembers.role, lastVisitedAt: roomMembers.lastVisitedAt })
    .from(roomMembers)
    .innerJoin(rooms, eq(rooms.id, roomMembers.roomId))
    .where(and(eq(roomMembers.userId, userId), isNull(rooms.archivedAt)))
    .orderBy(desc(roomMembers.lastVisitedAt));
}

export async function listPublicRooms(db: Database, opts: { search?: string; subject?: string; limit?: number }) {
  const conds = [eq(rooms.visibility, "public"), isNull(rooms.archivedAt)];
  if (opts.subject && SUBJECT_IDS.includes(opts.subject)) conds.push(eq(rooms.subject, opts.subject));
  if (opts.search?.trim()) {
    const q = `%${opts.search.trim().replace(/[%_\\]/g, (c) => `\\${c}`).slice(0, 60)}%`;
    conds.push(or(ilike(rooms.name, q), ilike(rooms.description, q))!);
  }
  const rows = await db
    .select({
      room: rooms,
      memberCount: sql<number>`(select count(*)::int from ${roomMembers} where ${roomMembers.roomId} = ${rooms.id})`,
    })
    .from(rooms)
    .where(and(...conds))
    .orderBy(desc(rooms.updatedAt))
    .limit(opts.limit ?? 60);
  return rows;
}

export async function membershipsFor(db: Database, userId: string, roomIds: string[]) {
  if (roomIds.length === 0) return new Map<string, RoomRole>();
  const rows = await db
    .select({ roomId: roomMembers.roomId, role: roomMembers.role })
    .from(roomMembers)
    .where(and(eq(roomMembers.userId, userId), inArray(roomMembers.roomId, roomIds)));
  return new Map(rows.map((r) => [r.roomId, r.role]));
}

export async function touchVisit(db: Database, roomId: string, userId: string) {
  await db
    .update(roomMembers)
    .set({ lastVisitedAt: new Date() })
    .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)));
}
