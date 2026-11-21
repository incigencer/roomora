"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db";
import { moderationActions, profiles, reports, roomBans, roomMembers, userBlocks, userPreferences, chatMessages } from "@/server/db/schema";
import { actionViewer } from "@/server/session";
import { getHub } from "@/server/realtime";
import * as Tasks from "@/server/tasks";
import * as Rooms from "@/server/rooms";
import * as Social from "@/server/social";
import { canModerate, getMembership } from "@/server/rooms";
import { isValidTimeZone } from "@/lib/stats/intervals";
import { AVATAR_COLORS } from "@/lib/avatar";

/**
 * Server actions. Every action resolves the viewer from the session cookie and scopes
 * all reads/writes to what that viewer is allowed to touch — ids passed from the client
 * are never trusted on their own.
 */

type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    const known = e instanceof Rooms.AccessError || (e instanceof Error && !/^(Failed query|relation|column)/.test(e.message));
    if (!known) console.error(e);
    return { ok: false, error: known && e instanceof Error ? e.message : "Something went wrong. Please try again." };
  }
}

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");

/* ─────────────── Tasks ─────────────── */

export async function createTaskAction(input: { title: string; subject?: string | null }) {
  return run(async () => {
    const v = await actionViewer();
    const task = await Tasks.createTask(await getDb(), v.id, { title: str(input.title, 300), subject: input.subject ? str(input.subject, 60) : null });
    await getHub()?.onTasksChanged(v.id);
    return task;
  });
}

export async function updateTaskAction(taskId: string, patch: { title?: string; subject?: string | null; done?: boolean }) {
  return run(async () => {
    const v = await actionViewer();
    const task = await Tasks.updateTask(await getDb(), v.id, str(taskId, 64), {
      title: patch.title === undefined ? undefined : str(patch.title, 300),
      subject: patch.subject === undefined ? undefined : patch.subject === null ? null : str(patch.subject, 60),
      done: typeof patch.done === "boolean" ? patch.done : undefined,
    });
    await getHub()?.onTasksChanged(v.id);
    return task;
  });
}

export async function deleteTaskAction(taskId: string) {
  return run(async () => {
    const v = await actionViewer();
    await Tasks.deleteTask(await getDb(), v.id, str(taskId, 64));
    await getHub()?.onTasksChanged(v.id);
    return undefined;
  });
}

export async function clearCompletedTasksAction() {
  return run(async () => {
    const v = await actionViewer();
    await Tasks.clearCompletedTasks(await getDb(), v.id);
    await getHub()?.onTasksChanged(v.id);
    return undefined;
  });
}

export async function reorderTasksAction(ids: string[]) {
  return run(async () => {
    const v = await actionViewer();
    if (!Array.isArray(ids)) throw new Error("Invalid order.");
    await Tasks.reorderTasks(await getDb(), v.id, ids.map((i) => str(i, 64)));
    await getHub()?.onTasksChanged(v.id);
    return undefined;
  });
}

/* ─────────────── Notes ─────────────── */

export async function createNoteAction() {
  return run(async () => Tasks.createNote(await getDb(), (await actionViewer()).id));
}

export async function saveNoteAction(noteId: string, patch: { title?: string; body?: string }) {
  return run(async () =>
    Tasks.saveNote(await getDb(), (await actionViewer()).id, str(noteId, 64), {
      title: patch.title === undefined ? undefined : str(patch.title, 120),
      body: patch.body === undefined ? undefined : str(patch.body, 50_000),
    }),
  );
}

export async function deleteNoteAction(noteId: string) {
  return run(async () => {
    await Tasks.deleteNote(await getDb(), (await actionViewer()).id, str(noteId, 64));
    return undefined;
  });
}

/* ─────────────── Rooms ─────────────── */

export async function createRoomAction(input: Rooms.CreateRoomInput) {
  return run(async () => {
    const v = await actionViewer();
    const db = await getDb();
    const room = await Rooms.createRoom(db, v.id, input);
    let inviteToken: string | null = null;
    if (room.visibility !== "public") inviteToken = (await Rooms.createInvite(db, room.id, v.id)).token;
    revalidatePath("/dashboard");
    return { id: room.id, inviteToken };
  });
}

export async function updateRoomAction(roomId: string, input: Rooms.CreateRoomInput) {
  return run(async () => {
    const v = await actionViewer();
    const room = await Rooms.updateRoom(await getDb(), str(roomId, 64), v.id, input);
    await getHub()?.onRoomUpdated(room.id);
    return { id: room.id };
  });
}

export async function deleteRoomAction(roomId: string) {
  return run(async () => {
    const v = await actionViewer();
    await Rooms.archiveRoom(await getDb(), str(roomId, 64), v.id);
    await getHub()?.onRoomDeleted(roomId);
    revalidatePath("/dashboard");
    return undefined;
  });
}

export async function leaveRoomAction(roomId: string) {
  return run(async () => {
    const v = await actionViewer();
    await Rooms.leaveRoom(await getDb(), str(roomId, 64), v.id);
    await getHub()?.removeFromRoom(roomId, v.id, "kicked");
    revalidatePath("/dashboard");
    return undefined;
  });
}

export async function joinRoomAction(roomId: string, inviteToken?: string) {
  return run(async () => {
    const v = await actionViewer();
    const { room } = await Rooms.joinRoom(await getDb(), str(roomId, 64), v.id, { inviteToken: inviteToken ? str(inviteToken, 80) : undefined });
    return { id: room.id };
  });
}

export async function createInviteAction(roomId: string, opts: { expiresInHours?: number | null; maxUses?: number | null }) {
  return run(async () => {
    const v = await actionViewer();
    const hours = opts.expiresInHours === null ? null : Math.min(24 * 30, Math.max(1, Number(opts.expiresInHours) || 24 * 7));
    const maxUses = opts.maxUses ? Math.min(500, Math.max(1, Math.round(Number(opts.maxUses)))) : null;
    const { token, invite } = await Rooms.createInvite(await getDb(), str(roomId, 64), v.id, { expiresInHours: hours, maxUses });
    return { token, id: invite.id, expiresAt: invite.expiresAt?.getTime() ?? null, maxUses: invite.maxUses };
  });
}

export async function listInvitesAction(roomId: string) {
  return run(async () => {
    const v = await actionViewer();
    const rows = await Rooms.listInvites(await getDb(), str(roomId, 64), v.id);
    return rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt.getTime(),
      expiresAt: r.expiresAt?.getTime() ?? null,
      maxUses: r.maxUses,
      useCount: r.useCount,
    }));
  });
}

export async function revokeInviteAction(inviteId: string) {
  return run(async () => {
    await Rooms.revokeInvite(await getDb(), str(inviteId, 64), (await actionViewer()).id);
    return undefined;
  });
}

/* ─────────────── Moderation & safety ─────────────── */

async function requireModerator(roomId: string, actorId: string, targetId: string) {
  const db = await getDb();
  const actor = await getMembership(db, roomId, actorId);
  if (!canModerate(actor)) throw new Error("Only the room owner or moderators can do that.");
  const target = await getMembership(db, roomId, targetId);
  if (targetId === actorId) throw new Error("You can't do that to yourself.");
  if (target?.role === "owner") throw new Error("The room owner can't be moderated.");
  if (target?.role === "moderator" && actor!.role !== "owner") throw new Error("Only the owner can moderate moderators.");
  return { db, actor: actor!, target };
}

export async function kickMemberAction(roomId: string, userId: string, ban: boolean) {
  return run(async () => {
    const v = await actionViewer();
    const { db } = await requireModerator(str(roomId, 64), v.id, str(userId, 64));
    await db.delete(roomMembers).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)));
    if (ban) {
      await db.insert(roomBans).values({ roomId, userId, bannedBy: v.id }).onConflictDoNothing();
      await Social.revokeInvitationsFor(db, roomId, userId);
    }
    await db.insert(moderationActions).values({ roomId, actorId: v.id, targetUserId: userId, action: ban ? "ban" : "kick" });
    await getHub()?.removeFromRoom(roomId, userId, ban ? "banned" : "kicked");
    return undefined;
  });
}

export async function muteMemberAction(roomId: string, userId: string, minutes: number | null) {
  return run(async () => {
    const v = await actionViewer();
    const { db, target } = await requireModerator(str(roomId, 64), v.id, str(userId, 64));
    if (!target) throw new Error("That person isn't in this room.");
    const until = minutes ? new Date(Date.now() + Math.min(60 * 24 * 7, Math.max(1, minutes)) * 60_000) : null;
    await db.update(roomMembers).set({ mutedUntil: until }).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)));
    await db.insert(moderationActions).values({ roomId, actorId: v.id, targetUserId: userId, action: until ? "mute" : "unmute", meta: { minutes } });
    await getHub()?.onMemberChanged(roomId, userId);
    return undefined;
  });
}

export async function setMemberRoleAction(roomId: string, userId: string, role: "moderator" | "member") {
  return run(async () => {
    const v = await actionViewer();
    const db = await getDb();
    const actor = await getMembership(db, str(roomId, 64), v.id);
    if (actor?.role !== "owner") throw new Error("Only the room owner can change roles.");
    if (userId === v.id) throw new Error("You're the owner already.");
    const next = role === "moderator" ? "moderator" : "member";
    await db.update(roomMembers).set({ role: next }).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, str(userId, 64))));
    await db.insert(moderationActions).values({ roomId, actorId: v.id, targetUserId: userId, action: next === "moderator" ? "promote" : "demote" });
    await getHub()?.onMemberChanged(roomId, userId);
    return undefined;
  });
}

export async function reportMessageAction(input: { roomId: string; messageId: string; reason: string; details?: string }) {
  return run(async () => {
    const v = await actionViewer();
    const db = await getDb();
    const m = await getMembership(db, str(input.roomId, 64), v.id);
    if (!m) throw new Error("Room not found.");
    const [msg] = await db
      .select()
      .from(chatMessages)
      .where(and(eq(chatMessages.id, str(input.messageId, 64)), eq(chatMessages.roomId, input.roomId)))
      .limit(1);
    if (!msg) throw new Error("Message not found.");
    await db.insert(reports).values({
      reporterId: v.id,
      reportedUserId: msg.userId,
      roomId: input.roomId,
      messageId: msg.id,
      messageBody: msg.body,
      reason: str(input.reason, 40) || "other",
      details: str(input.details, 1000) || null,
    });
    return undefined;
  });
}

export async function blockUserAction(userId: string, blocked: boolean) {
  return run(async () => {
    const v = await actionViewer();
    const db = await getDb();
    const target = str(userId, 64);
    if (target === v.id) throw new Error("You can't block yourself.");
    if (blocked) {
      await db.insert(userBlocks).values({ blockerId: v.id, blockedId: target }).onConflictDoNothing();
      // Blocking someone also ends any friendship or pending request between you.
      if (await Social.severFriendship(db, v.id, target)) getHub()?.onSocialChanged([v.id, target]);
    } else await db.delete(userBlocks).where(and(eq(userBlocks.blockerId, v.id), eq(userBlocks.blockedId, target)));
    await getHub()?.onBlocksChanged(v.id);
    return undefined;
  });
}

/* ─────────────── Friends, direct invitations & notifications ─────────────── */

/** Runs a social mutation, then pings the affected users' open tabs over the socket. */
async function social<T>(fn: (viewerId: string, db: Awaited<ReturnType<typeof getDb>>) => Promise<Social.SocialResult<T>>) {
  return run(async () => {
    const v = await actionViewer();
    const res = await fn(v.id, await getDb());
    getHub()?.onSocialChanged(res.notify);
    return res.data;
  });
}

export async function searchUsersAction(query: string) {
  return run(async () => Social.searchUsers(await getDb(), (await actionViewer()).id, str(query, 40)));
}

export async function listFriendsAction() {
  return run(async () => Social.listFriendsAndRequests(await getDb(), (await actionViewer()).id));
}

export async function sendFriendRequestAction(userId: string) {
  return social((me, db) => Social.sendFriendRequest(db, me, str(userId, 64)));
}

export async function respondFriendRequestAction(friendshipId: string, accept: boolean) {
  return social((me, db) => (accept ? Social.acceptFriendRequest(db, me, str(friendshipId, 64)) : Social.removeFriendship(db, me, str(friendshipId, 64), "decline")));
}

export async function cancelFriendRequestAction(friendshipId: string) {
  return social((me, db) => Social.removeFriendship(db, me, str(friendshipId, 64), "cancel"));
}

export async function removeFriendAction(friendshipId: string) {
  return social((me, db) => Social.removeFriendship(db, me, str(friendshipId, 64), "remove"));
}

export async function listNotificationsAction() {
  return run(async () => Social.listNotifications(await getDb(), (await actionViewer()).id));
}

export async function markNotificationsReadAction(ids?: string[]) {
  return social(async (me, db) => {
    await Social.markNotificationsRead(db, me, Array.isArray(ids) ? ids.slice(0, 100).map((i) => str(i, 64)) : undefined);
    return { data: undefined, notify: [me] };
  });
}

export async function listIncomingInvitationsAction() {
  return run(async () => {
    const v = await actionViewer();
    const db = await getDb();
    const [invitations, lists] = await Promise.all([Social.listIncomingInvitations(db, v.id), Social.listFriendsAndRequests(db, v.id)]);
    return { invitations, friendRequests: lists.incoming.length };
  });
}

export async function listInvitableFriendsAction(roomId: string) {
  return run(async () => Social.listInvitableFriends(await getDb(), str(roomId, 64), (await actionViewer()).id));
}

export async function inviteFriendsAction(roomId: string, userIds: string[]) {
  return social((me, db) => Social.inviteFriends(db, str(roomId, 64), me, Array.isArray(userIds) ? userIds.map((u) => str(u, 64)) : []));
}

export async function revokeRoomInvitationAction(invitationId: string) {
  return social((me, db) => Social.revokeRoomInvitation(db, me, str(invitationId, 64)));
}

export async function respondRoomInvitationAction(invitationId: string, accept: boolean) {
  const res = await social<{ roomId: string } | undefined>((me, db) =>
    accept ? Social.acceptRoomInvitation(db, me, str(invitationId, 64)) : Social.declineRoomInvitation(db, me, str(invitationId, 64)),
  );
  if (res.ok) revalidatePath("/dashboard");
  return res;
}

/* ─────────────── Profile & preferences ─────────────── */

export async function updateProfileAction(input: { displayName?: string; username?: string; avatarColor?: string }) {
  return run(async () => {
    const v = await actionViewer();
    const db = await getDb();
    const set: Partial<typeof profiles.$inferInsert> = {};
    if (input.displayName !== undefined) {
      const name = str(input.displayName, 40).replace(/\s+/g, " ").trim();
      if (name.length < 1) throw new Error("Display name can't be empty.");
      set.displayName = name;
    }
    if (input.username !== undefined) {
      const u = str(input.username, 24).toLowerCase();
      if (!/^[a-z0-9_]{3,20}$/.test(u)) throw new Error("Usernames are 3–20 characters: letters, numbers and underscores.");
      const [taken] = await db.select({ id: profiles.userId }).from(profiles).where(eq(profiles.username, u)).limit(1);
      if (taken && taken.id !== v.id) throw new Error("That username is taken.");
      set.username = u;
    }
    if (input.avatarColor !== undefined && (AVATAR_COLORS as readonly string[]).includes(input.avatarColor)) set.avatarColor = input.avatarColor;
    if (Object.keys(set).length) await db.update(profiles).set(set).where(eq(profiles.userId, v.id));
    await getHub()?.onProfileChanged(v.id);
    revalidatePath("/", "layout");
    return undefined;
  });
}

export async function updatePreferencesAction(input: Partial<{
  timezone: string;
  taskVisibility: "private" | "progress" | "tasks";
  followGroupTimer: boolean;
  ambientSound: string;
  ambientVolume: number;
  spotifyUrl: string | null;
  theme: "system" | "light" | "dark";
}>) {
  return run(async () => {
    const v = await actionViewer();
    const db = await getDb();
    const set: Partial<typeof userPreferences.$inferInsert> = {};
    if (input.timezone !== undefined && isValidTimeZone(input.timezone)) set.timezone = input.timezone;
    if (input.taskVisibility && ["private", "progress", "tasks"].includes(input.taskVisibility)) set.taskVisibility = input.taskVisibility;
    if (typeof input.followGroupTimer === "boolean") set.followGroupTimer = input.followGroupTimer;
    if (input.ambientSound && ["none", "rain", "brown", "waves", "fire", "cafe"].includes(input.ambientSound)) {
      set.ambientSound = input.ambientSound as typeof set.ambientSound;
    }
    if (typeof input.ambientVolume === "number") set.ambientVolume = Math.min(1, Math.max(0, input.ambientVolume));
    if (input.spotifyUrl !== undefined) {
      const url = input.spotifyUrl ? spotifyEmbedPath(input.spotifyUrl) : null;
      if (input.spotifyUrl && !url) throw new Error("Paste a link to a Spotify playlist, album, track or episode.");
      set.spotifyUrl = url;
    }
    if (input.theme && ["system", "light", "dark"].includes(input.theme)) set.theme = input.theme;
    if (Object.keys(set).length) await db.update(userPreferences).set(set).where(eq(userPreferences.userId, v.id));
    if (set.taskVisibility !== undefined || set.followGroupTimer !== undefined) await getHub()?.onProfileChanged(v.id);
    if (set.theme) revalidatePath("/", "layout");
    return undefined;
  });
}

/** Accepts open.spotify.com links (optionally with /intl-xx/) and returns "type/id". */
function spotifyEmbedPath(input: string): string | null {
  try {
    const u = new URL(input.trim());
    if (u.hostname !== "open.spotify.com") return null;
    const parts = u.pathname.split("/").filter(Boolean).filter((p) => !p.startsWith("intl-"));
    const [kind, id] = parts[0] === "embed" ? parts.slice(1) : parts;
    if (!["playlist", "album", "track", "episode", "show"].includes(kind) || !/^[A-Za-z0-9]{10,40}$/.test(id ?? "")) return null;
    return `${kind}/${id}`;
  } catch {
    return null;
  }
}
