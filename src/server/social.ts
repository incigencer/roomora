import { and, desc, eq, gt, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { Database } from "./db";
import { friendships, notifications, profiles, roomBans, roomInvitations, roomMembers, rooms, user, userBlocks } from "./db/schema";
import { AccessError, canModerate, getMembership, getRoom, isBanned } from "./rooms";
import type { PublicUser } from "@/lib/realtime/types";

/**
 * Friends, direct room invitations and in-app notifications. Every function takes the acting
 * user's id from the session (never from the client) and checks access itself; callers only
 * add the realtime ping (hub.onSocialChanged) for the users returned in `notify`.
 */

export const INVITATION_TTL_MS = 7 * 24 * 3600_000;
const MAX_PENDING_OUTGOING = 50;

export const pairKey = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);

const publicUserCols = {
  id: profiles.userId,
  displayName: profiles.displayName,
  username: profiles.username,
  avatarColor: profiles.avatarColor,
  image: user.image,
};

/* ─────────────── Profiles & discovery ─────────────── */

/** Users either side has blocked: they can't find, friend or invite each other. */
async function blockedEitherWay(db: Database, a: string, b: string) {
  const rows = await db
    .select({ x: userBlocks.blockerId })
    .from(userBlocks)
    .where(or(and(eq(userBlocks.blockerId, a), eq(userBlocks.blockedId, b)), and(eq(userBlocks.blockerId, b), eq(userBlocks.blockedId, a))))
    .limit(1);
  return rows.length > 0;
}

async function blockedSet(db: Database, userId: string) {
  const rows = await db
    .select({ a: userBlocks.blockerId, b: userBlocks.blockedId })
    .from(userBlocks)
    .where(or(eq(userBlocks.blockerId, userId), eq(userBlocks.blockedId, userId)));
  return new Set(rows.map((r) => (r.a === userId ? r.b : r.a)));
}

export type Relation = "self" | "friends" | "outgoing" | "incoming" | "none";

async function relationsFor(db: Database, viewerId: string, otherIds: string[]) {
  const out = new Map<string, { relation: Relation; friendshipId: string | null }>();
  if (otherIds.length === 0) return out;
  const rows = await db
    .select()
    .from(friendships)
    .where(inArray(friendships.pairKey, otherIds.map((o) => pairKey(viewerId, o))));
  for (const f of rows) {
    const other = f.requesterId === viewerId ? f.addresseeId : f.requesterId;
    const relation: Relation = f.status === "accepted" ? "friends" : f.requesterId === viewerId ? "outgoing" : "incoming";
    out.set(other, { relation, friendshipId: f.id });
  }
  return out;
}

export interface ProfileCard extends PublicUser {
  relation: Relation;
  friendshipId: string | null;
  joinedAt: number;
}

/** Finds people by username (prefix, case-insensitive). Never matches or returns emails. */
export async function searchUsers(db: Database, viewerId: string, rawQuery: string): Promise<ProfileCard[]> {
  const q = rawQuery.trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_]{2,20}$/.test(q)) return [];
  const rows = await db
    .select({ ...publicUserCols, joinedAt: profiles.createdAt })
    .from(profiles)
    .innerJoin(user, eq(user.id, profiles.userId))
    .where(and(ilike(profiles.username, `${q.replace(/_/g, "\\_")}%`), ne(profiles.userId, viewerId)))
    .orderBy(sql`length(${profiles.username})`, profiles.username)
    .limit(20);
  const blocked = await blockedSet(db, viewerId);
  const visible = rows.filter((r) => !blocked.has(r.id));
  const rel = await relationsFor(db, viewerId, visible.map((r) => r.id));
  return visible.map((r) => ({ ...r, joinedAt: r.joinedAt.getTime(), relation: rel.get(r.id)?.relation ?? "none", friendshipId: rel.get(r.id)?.friendshipId ?? null }));
}

/** The minimal public profile: name, handle, avatar, join date and the viewer's relation. */
export async function getProfileByUsername(db: Database, viewerId: string, username: string): Promise<ProfileCard | null> {
  const u = username.toLowerCase();
  if (!/^[a-z0-9_]{1,24}$/.test(u)) return null;
  const [row] = await db
    .select({ ...publicUserCols, joinedAt: profiles.createdAt })
    .from(profiles)
    .innerJoin(user, eq(user.id, profiles.userId))
    .where(eq(profiles.username, u))
    .limit(1);
  if (!row) return null;
  if (row.id === viewerId) return { ...row, joinedAt: row.joinedAt.getTime(), relation: "self", friendshipId: null };
  if (await blockedEitherWay(db, viewerId, row.id)) return null;
  const rel = (await relationsFor(db, viewerId, [row.id])).get(row.id);
  return { ...row, joinedAt: row.joinedAt.getTime(), relation: rel?.relation ?? "none", friendshipId: rel?.friendshipId ?? null };
}

/* ─────────────── Friend requests ─────────────── */

export interface SocialResult<T = undefined> {
  data: T;
  /** Users whose open tabs should refresh their social state. */
  notify: string[];
}

export async function sendFriendRequest(db: Database, viewerId: string, targetId: string): Promise<SocialResult<{ status: "pending" | "accepted"; friendshipId: string }>> {
  if (targetId === viewerId) throw new AccessError("You can't add yourself.");
  const [target] = await db.select({ id: profiles.userId }).from(profiles).where(eq(profiles.userId, targetId)).limit(1);
  // Blocked pairs get the same answer as unknown users, so blocks aren't revealed.
  if (!target || (await blockedEitherWay(db, viewerId, targetId))) throw new AccessError("That person can't be found.", "not_found");

  const [existing] = await db.select().from(friendships).where(eq(friendships.pairKey, pairKey(viewerId, targetId))).limit(1);
  if (existing?.status === "accepted") throw new AccessError("You're already friends.");
  if (existing && existing.requesterId === viewerId) throw new AccessError("Your request is already waiting for a reply.");
  // They already asked us: sending one back simply accepts theirs.
  if (existing) return { data: { status: "accepted", friendshipId: existing.id }, notify: (await acceptFriendRequest(db, viewerId, existing.id)).notify };

  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(friendships)
    .where(and(eq(friendships.requesterId, viewerId), eq(friendships.status, "pending")));
  if (n >= MAX_PENDING_OUTGOING) throw new AccessError("You have a lot of requests waiting already. Give people a little time to reply.");

  const [f] = await db
    .insert(friendships)
    .values({ requesterId: viewerId, addresseeId: targetId, pairKey: pairKey(viewerId, targetId) })
    .onConflictDoNothing()
    .returning();
  if (!f) throw new AccessError("Your request is already waiting for a reply.");
  await db.insert(notifications).values({ userId: targetId, type: "friend_request", actorId: viewerId, friendshipId: f.id });
  return { data: { status: "pending", friendshipId: f.id }, notify: [viewerId, targetId] };
}

async function getFriendship(db: Database, friendshipId: string, viewerId: string) {
  const [f] = await db
    .select()
    .from(friendships)
    .where(and(eq(friendships.id, friendshipId), or(eq(friendships.requesterId, viewerId), eq(friendships.addresseeId, viewerId))))
    .limit(1);
  return f ?? null;
}

export async function acceptFriendRequest(db: Database, viewerId: string, friendshipId: string): Promise<SocialResult> {
  const f = await getFriendship(db, friendshipId, viewerId);
  if (!f || f.status !== "pending" || f.addresseeId !== viewerId) throw new AccessError("This request is no longer available.", "not_found");
  if (await blockedEitherWay(db, f.requesterId, f.addresseeId)) throw new AccessError("This request is no longer available.", "not_found");
  const updated = await db
    .update(friendships)
    .set({ status: "accepted", acceptedAt: new Date() })
    .where(and(eq(friendships.id, f.id), eq(friendships.status, "pending")))
    .returning({ id: friendships.id });
  if (updated.length === 0) throw new AccessError("This request is no longer available.", "not_found");
  await db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.friendshipId, f.id), eq(notifications.userId, viewerId), isNull(notifications.readAt)));
  await db.insert(notifications).values({ userId: f.requesterId, type: "friend_accepted", actorId: viewerId, friendshipId: f.id });
  return { data: undefined, notify: [f.requesterId, f.addresseeId] };
}

/** Decline (addressee), cancel (requester) or unfriend (either): the row and its notifications go. */
export async function removeFriendship(db: Database, viewerId: string, friendshipId: string, expect: "decline" | "cancel" | "remove"): Promise<SocialResult> {
  const f = await getFriendship(db, friendshipId, viewerId);
  const ok =
    f &&
    (expect === "remove"
      ? f.status === "accepted"
      : f.status === "pending" && (expect === "decline" ? f.addresseeId === viewerId : f.requesterId === viewerId));
  if (!f || !ok) throw new AccessError(expect === "remove" ? "You're not friends with this person." : "This request is no longer available.", "not_found");
  await db.delete(friendships).where(eq(friendships.id, f.id));
  return { data: undefined, notify: [f.requesterId, f.addresseeId] };
}

/** Removes any friendship or request between two users (used when one blocks the other). */
export async function severFriendship(db: Database, a: string, b: string) {
  const rows = await db.delete(friendships).where(eq(friendships.pairKey, pairKey(a, b))).returning({ id: friendships.id });
  return rows.length > 0;
}

export interface FriendEntry extends PublicUser {
  friendshipId: string;
  since: number;
}

export async function listFriendsAndRequests(db: Database, viewerId: string) {
  const rows = await db
    .select({ f: friendships, ...publicUserCols })
    .from(friendships)
    .innerJoin(
      profiles,
      sql`${profiles.userId} = case when ${friendships.requesterId} = ${viewerId} then ${friendships.addresseeId} else ${friendships.requesterId} end`,
    )
    .innerJoin(user, eq(user.id, profiles.userId))
    .where(or(eq(friendships.requesterId, viewerId), eq(friendships.addresseeId, viewerId)))
    .orderBy(desc(friendships.createdAt));
  const friends: FriendEntry[] = [];
  const incoming: FriendEntry[] = [];
  const outgoing: FriendEntry[] = [];
  for (const { f, ...u } of rows) {
    const entry = { ...u, friendshipId: f.id, since: (f.acceptedAt ?? f.createdAt).getTime() };
    if (f.status === "accepted") friends.push(entry);
    else (f.requesterId === viewerId ? outgoing : incoming).push(entry);
  }
  friends.sort((x, y) => x.displayName.localeCompare(y.displayName));
  return { friends, incoming, outgoing };
}

export async function areFriends(db: Database, a: string, b: string) {
  const [f] = await db
    .select({ id: friendships.id })
    .from(friendships)
    .where(and(eq(friendships.pairKey, pairKey(a, b)), eq(friendships.status, "accepted")))
    .limit(1);
  return !!f;
}

/* ─────────────── Direct room invitations ─────────────── */

/** Same rule as invitation links: anyone in a public room; owners and moderators otherwise. */
export async function assertCanInvite(db: Database, roomId: string, actorId: string) {
  const room = await getRoom(db, roomId);
  const m = room ? await getMembership(db, roomId, actorId) : null;
  if (!room || !m) throw new AccessError("Room not found", "not_found");
  if (room.visibility !== "public" && !canModerate(m)) throw new AccessError("Only the room owner or moderators can invite people to this room.");
  return room;
}

export type InvitableStatus = "available" | "member" | "invited" | "unavailable";

/** The viewer's friends with what inviting each of them to this room would mean. */
export async function listInvitableFriends(db: Database, roomId: string, viewerId: string) {
  await assertCanInvite(db, roomId, viewerId);
  const { friends } = await listFriendsAndRequests(db, viewerId);
  if (friends.length === 0) return [];
  const ids = friends.map((f) => f.id);
  const [members, pending, bans] = await Promise.all([
    db.select({ id: roomMembers.userId }).from(roomMembers).where(and(eq(roomMembers.roomId, roomId), inArray(roomMembers.userId, ids))),
    db
      .select({ id: roomInvitations.inviteeId, invitationId: roomInvitations.id })
      .from(roomInvitations)
      .where(and(eq(roomInvitations.roomId, roomId), eq(roomInvitations.status, "pending"), gt(roomInvitations.expiresAt, new Date()), inArray(roomInvitations.inviteeId, ids))),
    db.select({ id: roomBans.userId }).from(roomBans).where(and(eq(roomBans.roomId, roomId), inArray(roomBans.userId, ids))),
  ]);
  const memberSet = new Set(members.map((m) => m.id));
  const pendingMap = new Map(pending.map((p) => [p.id, p.invitationId]));
  const banned = new Set(bans.map((b) => b.id));
  return friends.map((f) => {
    const status: InvitableStatus = memberSet.has(f.id) ? "member" : banned.has(f.id) ? "unavailable" : pendingMap.has(f.id) ? "invited" : "available";
    return { ...f, status, invitationId: pendingMap.get(f.id) ?? null };
  });
}

/** Sends in-app invitations to some of the viewer's friends. Skips anyone who can't be invited. */
export async function inviteFriends(db: Database, roomId: string, viewerId: string, inviteeIds: string[]): Promise<SocialResult<{ invited: number; skipped: number }>> {
  await assertCanInvite(db, roomId, viewerId);
  const unique = [...new Set(inviteeIds)].filter((id) => id !== viewerId).slice(0, 50);
  const options = new Map((await listInvitableFriends(db, roomId, viewerId)).map((f) => [f.id, f.status]));
  const notify = [viewerId];
  let invited = 0;
  for (const inviteeId of unique) {
    // Only accepted friends, never members, banned people or anyone already holding an invite.
    if (options.get(inviteeId) !== "available") continue;
    // A stale pending invitation that expired is closed so the unique index allows a fresh one.
    await db
      .update(roomInvitations)
      .set({ status: "revoked", respondedAt: new Date() })
      .where(and(eq(roomInvitations.roomId, roomId), eq(roomInvitations.inviteeId, inviteeId), eq(roomInvitations.status, "pending")));
    const [inv] = await db
      .insert(roomInvitations)
      .values({ roomId, inviterId: viewerId, inviteeId, expiresAt: new Date(Date.now() + INVITATION_TTL_MS) })
      .onConflictDoNothing()
      .returning();
    if (!inv) continue;
    await db.insert(notifications).values({ userId: inviteeId, type: "room_invite", actorId: viewerId, invitationId: inv.id });
    notify.push(inviteeId);
    invited++;
  }
  return { data: { invited, skipped: unique.length - invited }, notify };
}

async function loadInvitation(db: Database, invitationId: string) {
  const [inv] = await db.select().from(roomInvitations).where(eq(roomInvitations.id, invitationId)).limit(1);
  return inv ?? null;
}

const INVALID_INVITATION = "This invitation is no longer valid.";

/**
 * Accepts an invitation addressed to the viewer and makes them a member. Fails for anyone else,
 * and for invitations that were revoked, expired, already answered, for closed rooms, banned
 * invitees, or when the inviter has since lost the right to invite.
 */
export async function acceptRoomInvitation(db: Database, viewerId: string, invitationId: string): Promise<SocialResult<{ roomId: string }>> {
  const inv = await loadInvitation(db, invitationId);
  if (!inv || inv.inviteeId !== viewerId) throw new AccessError(INVALID_INVITATION, "invalid_invite");
  const room = await getRoom(db, inv.roomId);
  if (!room) throw new AccessError(INVALID_INVITATION, "invalid_invite");
  if (await isBanned(db, inv.roomId, viewerId)) throw new AccessError("You can't join this room.", "banned");
  if (inv.status === "accepted" && (await getMembership(db, inv.roomId, viewerId))) return { data: { roomId: inv.roomId }, notify: [] };
  if (inv.status !== "pending" || inv.expiresAt.getTime() < Date.now()) throw new AccessError(INVALID_INVITATION, "invalid_invite");
  try {
    await assertCanInvite(db, inv.roomId, inv.inviterId);
  } catch {
    throw new AccessError(INVALID_INVITATION, "invalid_invite");
  }
  const claimed = await db
    .update(roomInvitations)
    .set({ status: "accepted", respondedAt: new Date() })
    .where(and(eq(roomInvitations.id, inv.id), eq(roomInvitations.status, "pending")))
    .returning({ id: roomInvitations.id });
  if (claimed.length === 0) throw new AccessError(INVALID_INVITATION, "invalid_invite");
  await db.insert(roomMembers).values({ roomId: inv.roomId, userId: viewerId, role: "member" }).onConflictDoNothing();
  await markInvitationRead(db, viewerId, inv.id);
  return { data: { roomId: inv.roomId }, notify: [viewerId, inv.inviterId] };
}

export async function declineRoomInvitation(db: Database, viewerId: string, invitationId: string): Promise<SocialResult> {
  const inv = await loadInvitation(db, invitationId);
  if (!inv || inv.inviteeId !== viewerId) throw new AccessError(INVALID_INVITATION, "invalid_invite");
  await db
    .update(roomInvitations)
    .set({ status: "declined", respondedAt: new Date() })
    .where(and(eq(roomInvitations.id, inv.id), eq(roomInvitations.status, "pending")));
  await markInvitationRead(db, viewerId, inv.id);
  return { data: undefined, notify: [viewerId, inv.inviterId] };
}

/** The inviter, or a moderator of the room, can withdraw a pending invitation. */
export async function revokeRoomInvitation(db: Database, viewerId: string, invitationId: string): Promise<SocialResult> {
  const inv = await loadInvitation(db, invitationId);
  if (!inv || inv.status !== "pending") throw new AccessError(INVALID_INVITATION, "invalid_invite");
  if (inv.inviterId !== viewerId && !canModerate(await getMembership(db, inv.roomId, viewerId))) throw new AccessError("You can't withdraw this invitation.");
  await db.update(roomInvitations).set({ status: "revoked", respondedAt: new Date() }).where(eq(roomInvitations.id, inv.id));
  return { data: undefined, notify: [viewerId, inv.inviteeId] };
}

/** Closes a banned user's open invitations to a room. */
export async function revokeInvitationsFor(db: Database, roomId: string, userId: string) {
  await db
    .update(roomInvitations)
    .set({ status: "revoked", respondedAt: new Date() })
    .where(and(eq(roomInvitations.roomId, roomId), eq(roomInvitations.inviteeId, userId), eq(roomInvitations.status, "pending")));
}

async function markInvitationRead(db: Database, userId: string, invitationId: string) {
  await db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.invitationId, invitationId), eq(notifications.userId, userId), isNull(notifications.readAt)));
}

export interface IncomingInvitation {
  id: string;
  room: { id: string; name: string; subject: string; theme: string; visibility: "public" | "unlisted" | "private" };
  inviter: PublicUser;
  createdAt: number;
  expiresAt: number;
}

/** Open invitations for the viewer's dashboard (live rooms only). */
export async function listIncomingInvitations(db: Database, viewerId: string): Promise<IncomingInvitation[]> {
  const rows = await db
    .select({ inv: roomInvitations, room: rooms, ...publicUserCols })
    .from(roomInvitations)
    .innerJoin(rooms, eq(rooms.id, roomInvitations.roomId))
    .innerJoin(profiles, eq(profiles.userId, roomInvitations.inviterId))
    .innerJoin(user, eq(user.id, profiles.userId))
    .where(and(eq(roomInvitations.inviteeId, viewerId), eq(roomInvitations.status, "pending"), gt(roomInvitations.expiresAt, new Date()), isNull(rooms.archivedAt)))
    .orderBy(desc(roomInvitations.createdAt))
    .limit(20);
  return rows.map(({ inv, room, ...u }) => ({
    id: inv.id,
    room: { id: room.id, name: room.name, subject: room.subject, theme: room.theme, visibility: room.visibility },
    inviter: u,
    createdAt: inv.createdAt.getTime(),
    expiresAt: inv.expiresAt.getTime(),
  }));
}

/* ─────────────── Notifications ─────────────── */

export interface NotificationDTO {
  id: string;
  type: "friend_request" | "friend_accepted" | "room_invite";
  createdAt: number;
  read: boolean;
  actor: PublicUser | null;
  /** friend_request: still waiting for the viewer's answer. */
  friendshipId: string | null;
  pending: boolean;
  /** room_invite only. */
  invitation: { id: string; roomId: string; roomName: string; status: "pending" | "accepted" | "declined" | "revoked" | "expired" | "closed" } | null;
}

export async function listNotifications(db: Database, viewerId: string, limit = 30): Promise<{ items: NotificationDTO[]; unread: number }> {
  const rows = await db
    .select({
      n: notifications,
      actor: { ...publicUserCols },
      friendship: friendships,
      inv: roomInvitations,
      roomName: rooms.name,
      roomArchived: rooms.archivedAt,
    })
    .from(notifications)
    .leftJoin(profiles, eq(profiles.userId, notifications.actorId))
    .leftJoin(user, eq(user.id, notifications.actorId))
    .leftJoin(friendships, eq(friendships.id, notifications.friendshipId))
    .leftJoin(roomInvitations, eq(roomInvitations.id, notifications.invitationId))
    .leftJoin(rooms, eq(rooms.id, roomInvitations.roomId))
    .where(eq(notifications.userId, viewerId))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
  const [{ unread }] = await db
    .select({ unread: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, viewerId), isNull(notifications.readAt)));
  const blocked = await blockedSet(db, viewerId);
  const now = Date.now();
  const items = rows
    .filter((r) => !(r.n.actorId && blocked.has(r.n.actorId)))
    .map(({ n, actor, friendship, inv, roomName, roomArchived }): NotificationDTO => {
      let invitation: NotificationDTO["invitation"] = null;
      if (inv) {
        const status = roomArchived ? "closed" : inv.status === "pending" && inv.expiresAt.getTime() < now ? "expired" : inv.status;
        invitation = { id: inv.id, roomId: inv.roomId, roomName: roomName ?? "a room", status };
      }
      return {
        id: n.id,
        type: n.type,
        createdAt: n.createdAt.getTime(),
        read: n.readAt !== null,
        actor: actor?.id ? (actor as PublicUser) : null,
        friendshipId: friendship?.id ?? null,
        pending: n.type === "friend_request" && friendship?.status === "pending",
        invitation,
      };
    });
  return { items, unread };
}

export async function markNotificationsRead(db: Database, viewerId: string, ids?: string[]) {
  const conds = [eq(notifications.userId, viewerId), isNull(notifications.readAt)];
  if (ids) {
    if (ids.length === 0) return;
    conds.push(inArray(notifications.id, ids));
  }
  await db.update(notifications).set({ readAt: new Date() }).where(and(...conds));
}
