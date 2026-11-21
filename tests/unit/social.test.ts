import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Database } from "@/server/db";
import { roomBans, roomInvitations, roomMembers, user, userBlocks } from "@/server/db/schema";
import { ensureProfile } from "@/server/auth";
import { AccessError, createRoom, getMembership, joinRoom } from "@/server/rooms";
import {
  acceptFriendRequest,
  acceptRoomInvitation,
  declineRoomInvitation,
  getProfileByUsername,
  inviteFriends,
  listFriendsAndRequests,
  listIncomingInvitations,
  listInvitableFriends,
  listNotifications,
  markNotificationsRead,
  removeFriendship,
  revokeRoomInvitation,
  searchUsers,
  sendFriendRequest,
} from "@/server/social";

/** Friends, direct invitations and notifications against PGlite with the real migrations. */
let db: Database;

async function makeUser(name: string) {
  const id = `u-${name}`;
  await db.insert(user).values({ id, name, email: `${name}@example.com`, emailVerified: true });
  await ensureProfile(db, { id, name, email: `${name}@example.com` });
  return id;
}

async function befriend(a: string, b: string) {
  await sendFriendRequest(db, a, b);
  const { incoming } = await listFriendsAndRequests(db, b);
  await acceptFriendRequest(db, b, incoming.find((r) => r.id === a)!.friendshipId);
}

beforeAll(async () => {
  process.env.PGLITE_DIR = "memory://";
  delete process.env.DATABASE_URL;
  const mod = await import("@/server/db");
  await mod.runMigrations();
  db = await mod.getDb();
}, 60_000);

describe("user discovery", () => {
  it("finds people by username prefix without exposing emails, and never the viewer", async () => {
    const me = await makeUser("searcher");
    await makeUser("hazel");
    await makeUser("hazelnut");
    const results = await searchUsers(db, me, "@Haz");
    expect(results.map((r) => r.username)).toEqual(["hazel", "hazelnut"]);
    expect(JSON.stringify(results)).not.toContain("@example.com");
    expect(await searchUsers(db, me, "searcher")).toEqual([]);
    expect(await searchUsers(db, me, "h")).toEqual([]); // too short
  });

  it("hides blocked people from search and profiles", async () => {
    const a = await makeUser("blocka");
    const b = await makeUser("blockb");
    await db.insert(userBlocks).values({ blockerId: b, blockedId: a });
    expect(await searchUsers(db, a, "blockb")).toEqual([]);
    expect(await getProfileByUsername(db, a, "blockb")).toBeNull();
    await expect(sendFriendRequest(db, a, b)).rejects.toBeInstanceOf(AccessError);
  });
});

describe("friend requests", () => {
  it("send → accept makes a mutual friendship visible to both, with notifications", async () => {
    const a = await makeUser("ann");
    const b = await makeUser("ben");
    const sent = await sendFriendRequest(db, a, b);
    expect(sent.notify.sort()).toEqual([a, b].sort());
    expect((await listFriendsAndRequests(db, a)).outgoing.map((r) => r.id)).toEqual([b]);

    const bNotes = await listNotifications(db, b);
    expect(bNotes.unread).toBe(1);
    expect(bNotes.items[0]).toMatchObject({ type: "friend_request", pending: true, actor: { id: a } });

    await acceptFriendRequest(db, b, bNotes.items[0].friendshipId!);
    expect((await listFriendsAndRequests(db, a)).friends.map((f) => f.id)).toEqual([b]);
    expect((await listFriendsAndRequests(db, b)).friends.map((f) => f.id)).toEqual([a]);
    expect((await listNotifications(db, a)).items[0]).toMatchObject({ type: "friend_accepted", actor: { id: b } });
    expect((await listNotifications(db, b)).unread).toBe(0); // accepting marks the request read
    expect((await getProfileByUsername(db, a, "ben"))?.relation).toBe("friends");
  });

  it("prevents self requests and duplicates; a request back accepts the original", async () => {
    const a = await makeUser("cara");
    const b = await makeUser("dev");
    await expect(sendFriendRequest(db, a, a)).rejects.toThrow(/yourself/);
    await sendFriendRequest(db, a, b);
    await expect(sendFriendRequest(db, a, b)).rejects.toThrow(/already waiting/);
    const back = await sendFriendRequest(db, b, a);
    expect(back.data.status).toBe("accepted");
    await expect(sendFriendRequest(db, a, b)).rejects.toThrow(/already friends/);
  });

  it("decline and cancel remove the request; only the right side can do each", async () => {
    const a = await makeUser("eve");
    const b = await makeUser("finn");
    await sendFriendRequest(db, a, b);
    const id = (await listFriendsAndRequests(db, b)).incoming[0].friendshipId;
    await expect(acceptFriendRequest(db, a, id)).rejects.toBeInstanceOf(AccessError); // requester can't accept
    await expect(removeFriendship(db, a, id, "decline")).rejects.toBeInstanceOf(AccessError);
    await removeFriendship(db, b, id, "decline");
    expect((await listFriendsAndRequests(db, a)).outgoing).toEqual([]);
    expect((await listNotifications(db, b)).items).toEqual([]); // the request notification is gone too

    await sendFriendRequest(db, a, b);
    const id2 = (await listFriendsAndRequests(db, a)).outgoing[0].friendshipId;
    await expect(removeFriendship(db, b, id2, "cancel")).rejects.toBeInstanceOf(AccessError);
    await removeFriendship(db, a, id2, "cancel");
    expect((await listFriendsAndRequests(db, b)).incoming).toEqual([]);
  });

  it("removing a friend ends it for both, and outsiders can't touch the friendship", async () => {
    const a = await makeUser("gus");
    const b = await makeUser("hana");
    const c = await makeUser("ivo");
    await befriend(a, b);
    const id = (await listFriendsAndRequests(db, a)).friends[0].friendshipId;
    await expect(removeFriendship(db, c, id, "remove")).rejects.toBeInstanceOf(AccessError);
    await removeFriendship(db, b, id, "remove");
    expect((await listFriendsAndRequests(db, a)).friends).toEqual([]);
    expect((await listFriendsAndRequests(db, b)).friends).toEqual([]);
  });
});

describe("direct room invitations", () => {
  it("a friend invited to a private room gets a notification (even offline) and membership on accept", async () => {
    const owner = await makeUser("olive");
    const friend = await makeUser("pia");
    const stranger = await makeUser("quinn");
    await befriend(owner, friend);
    const room = await createRoom(db, owner, { name: "Secret Lab", visibility: "private" });

    // Without an invitation the private room stays closed.
    await expect(joinRoom(db, room.id, friend)).rejects.toBeInstanceOf(AccessError);

    const sent = await inviteFriends(db, room.id, owner, [friend, stranger, owner]);
    expect(sent.data).toEqual({ invited: 1, skipped: 1 }); // strangers can't be invited; self ignored
    expect(sent.notify).toContain(friend);

    const notes = await listNotifications(db, friend);
    expect(notes.items[0]).toMatchObject({ type: "room_invite", invitation: { roomName: "Secret Lab", status: "pending" } });
    expect((await listIncomingInvitations(db, friend)).map((i) => i.room.id)).toEqual([room.id]);
    expect((await listInvitableFriends(db, room.id, owner)).find((f) => f.id === friend)?.status).toBe("invited");

    // Invitations are recipient-specific.
    const invitationId = notes.items[0].invitation!.id;
    await expect(acceptRoomInvitation(db, stranger, invitationId)).rejects.toBeInstanceOf(AccessError);
    expect(await getMembership(db, room.id, stranger)).toBeNull();

    const accepted = await acceptRoomInvitation(db, friend, invitationId);
    expect(accepted.data.roomId).toBe(room.id);
    expect((await getMembership(db, room.id, friend))?.role).toBe("member");
    expect((await joinRoom(db, room.id, friend)).membership.role).toBe("member");
    expect((await listNotifications(db, friend)).items[0].invitation?.status).toBe("accepted");
    expect(await listIncomingInvitations(db, friend)).toEqual([]);
  });

  it("declined, revoked and expired invitations grant nothing", async () => {
    const owner = await makeUser("rosa");
    const [a, b, c] = await Promise.all(["sam", "tia", "uma"].map(makeUser));
    for (const f of [a, b, c]) await befriend(owner, f);
    const room = await createRoom(db, owner, { name: "Quiet Corner", visibility: "private" });
    await inviteFriends(db, room.id, owner, [a, b, c]);
    const idFor = async (u: string) => (await listIncomingInvitations(db, u))[0].id;

    const ia = await idFor(a);
    await declineRoomInvitation(db, a, ia);
    await expect(acceptRoomInvitation(db, a, ia)).rejects.toBeInstanceOf(AccessError);
    expect(await getMembership(db, room.id, a)).toBeNull();

    const ib = await idFor(b);
    await revokeRoomInvitation(db, owner, ib);
    await expect(acceptRoomInvitation(db, b, ib)).rejects.toBeInstanceOf(AccessError);
    expect(await getMembership(db, room.id, b)).toBeNull();

    const ic = await idFor(c);
    await db.update(roomInvitations).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(roomInvitations.id, ic));
    await expect(acceptRoomInvitation(db, c, ic)).rejects.toBeInstanceOf(AccessError);
    expect(await getMembership(db, room.id, c)).toBeNull();
    expect((await listNotifications(db, c)).items[0].invitation?.status).toBe("expired");
    // An expired invite can be replaced by a fresh one.
    expect((await inviteFriends(db, room.id, owner, [c])).data.invited).toBe(1);
  });

  it("only owners/moderators invite to private rooms; banned users can't be invited or accept", async () => {
    const owner = await makeUser("vera");
    const member = await makeUser("walt");
    const friend = await makeUser("xena");
    await befriend(owner, member);
    await befriend(member, friend);
    await befriend(owner, friend);
    const room = await createRoom(db, owner, { name: "Owners Only", visibility: "private" });
    await inviteFriends(db, room.id, owner, [member]);
    await acceptRoomInvitation(db, member, (await listIncomingInvitations(db, member))[0].id);

    // A plain member of a private room can't invite.
    await expect(inviteFriends(db, room.id, member, [friend])).rejects.toBeInstanceOf(AccessError);

    // Invite, then ban before acceptance: the invitation no longer works.
    await inviteFriends(db, room.id, owner, [friend]);
    const inv = (await listIncomingInvitations(db, friend))[0].id;
    await db.insert(roomBans).values({ roomId: room.id, userId: friend, bannedBy: owner });
    await expect(acceptRoomInvitation(db, friend, inv)).rejects.toMatchObject({ code: "banned" });
    expect(await getMembership(db, room.id, friend)).toBeNull();
    await db.update(roomInvitations).set({ status: "revoked" }).where(eq(roomInvitations.id, inv));
    expect((await listInvitableFriends(db, room.id, owner)).find((f) => f.id === friend)?.status).toBe("unavailable");
    expect((await inviteFriends(db, room.id, owner, [friend])).data.invited).toBe(0);
  });

  it("an invitation stops working if the inviter loses the right to invite", async () => {
    const owner = await makeUser("yuri");
    const mod = await makeUser("zoe");
    const friend = await makeUser("abe");
    await befriend(owner, mod);
    await befriend(mod, friend);
    const room = await createRoom(db, owner, { name: "Mod Room", visibility: "unlisted" });
    await inviteFriends(db, room.id, owner, [mod]);
    await acceptRoomInvitation(db, mod, (await listIncomingInvitations(db, mod))[0].id);
    await db.update(roomMembers).set({ role: "moderator" }).where(and(eq(roomMembers.roomId, room.id), eq(roomMembers.userId, mod)));
    await inviteFriends(db, room.id, mod, [friend]);
    const inv = (await listIncomingInvitations(db, friend))[0].id;
    await db.update(roomMembers).set({ role: "member" }).where(and(eq(roomMembers.roomId, room.id), eq(roomMembers.userId, mod)));
    await expect(acceptRoomInvitation(db, friend, inv)).rejects.toBeInstanceOf(AccessError);
  });

  it("any member of a public room may invite friends", async () => {
    const owner = await makeUser("bea");
    const member = await makeUser("cal");
    const friend = await makeUser("dot");
    await befriend(member, friend);
    const room = await createRoom(db, owner, { name: "Open Hall", visibility: "public" });
    await joinRoom(db, room.id, member);
    expect((await inviteFriends(db, room.id, member, [friend])).data.invited).toBe(1);
  });
});

describe("notifications", () => {
  it("marks individual or all notifications as read, scoped to the viewer", async () => {
    const a = await makeUser("eli");
    const b = await makeUser("fay");
    const c = await makeUser("gil");
    await sendFriendRequest(db, b, a);
    await sendFriendRequest(db, c, a);
    const { items } = await listNotifications(db, a);
    expect(items).toHaveLength(2);
    await markNotificationsRead(db, b, [items[0].id]); // someone else's id: no effect
    expect((await listNotifications(db, a)).unread).toBe(2);
    await markNotificationsRead(db, a, [items[0].id]);
    expect((await listNotifications(db, a)).unread).toBe(1);
    await markNotificationsRead(db, a);
    expect((await listNotifications(db, a)).unread).toBe(0);
  });
});
