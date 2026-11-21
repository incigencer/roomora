import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { TimerConfig, TimerState } from "@/lib/timer/engine";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/* ────────────────────────────── Auth (Better Auth core tables) ────────────────────────────── */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

/**
 * Linked sign-in methods. `providerId = "credential"` holds the password hash; any external
 * identity (Google, NewPrep via OIDC, …) is one row with `providerId` + the provider's
 * stable subject in `accountId`. This is Roomora's external-identity link table.
 */
export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("account_user_idx").on(t.userId),
    uniqueIndex("account_provider_subject_uq").on(t.providerId, t.accountId),
  ],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

/* ────────────────────────────── Profiles & preferences (user-owned) ────────────────────────────── */

export const profiles = pgTable("profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** Lowercase, unique, public handle. */
  username: text("username").notNull().unique(),
  displayName: text("display_name").notNull(),
  avatarColor: text("avatar_color").notNull().default("lavender"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type TaskVisibility = "private" | "progress" | "tasks";
export type AmbientSound = "none" | "rain" | "brown" | "waves" | "fire" | "cafe";

export const userPreferences = pgTable("user_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  timezone: text("timezone").notNull().default("UTC"),
  /** What room members can see of this user's tasks. Private by default. */
  taskVisibility: text("task_visibility").$type<TaskVisibility>().notNull().default("private"),
  /** Count group-timer focus time while present in a room. */
  followGroupTimer: boolean("follow_group_timer").notNull().default(true),
  ambientSound: text("ambient_sound").$type<AmbientSound>().notNull().default("none"),
  ambientVolume: real("ambient_volume").notNull().default(0.5),
  spotifyUrl: text("spotify_url"),
  theme: text("theme").$type<"system" | "light" | "dark">().notNull().default("light"),
  updatedAt: updatedAt(),
});

/* ────────────────────────────── Rooms (room-owned) ────────────────────────────── */

export type RoomVisibility = "public" | "unlisted" | "private";
export type RoomRole = "owner" | "moderator" | "member";

export const rooms = pgTable(
  "rooms",
  {
    id: id(),
    name: text("name").notNull(),
    description: text("description"),
    subject: text("subject").notNull().default("general"),
    visibility: text("visibility").$type<RoomVisibility>().notNull().default("public"),
    maxParticipants: integer("max_participants"),
    membersCanControlTimer: boolean("members_can_control_timer").notNull().default(false),
    theme: text("theme").notNull().default("lavender"),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [
    index("rooms_visibility_idx").on(t.visibility, t.subject),
    index("rooms_owner_idx").on(t.ownerId),
  ],
);

export const roomMembers = pgTable(
  "room_members",
  {
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").$type<RoomRole>().notNull().default("member"),
    mutedUntil: timestamp("muted_until", { withTimezone: true }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    lastVisitedAt: timestamp("last_visited_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] }), index("room_members_user_idx").on(t.userId)],
);

export const roomBans = pgTable(
  "room_bans",
  {
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    bannedBy: text("banned_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] })],
);

/** Invitation links. Only a SHA-256 hash of the token is stored. */
export const roomInvites = pgTable(
  "room_invites",
  {
    id: id(),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    maxUses: integer("max_uses"),
    useCount: integer("use_count").notNull().default(0),
  },
  (t) => [index("room_invites_room_idx").on(t.roomId)],
);

/* ────────────────────────────── Timers (authoritative state, no ticks) ────────────────────────────── */

/** Shared room state: the authoritative group timer for a room. */
export const groupTimers = pgTable("group_timers", {
  roomId: text("room_id")
    .primaryKey()
    .references(() => rooms.id, { onDelete: "cascade" }),
  config: jsonb("config").$type<TimerConfig>().notNull(),
  state: jsonb("state").$type<TimerState>().notNull(),
  updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  updatedAt: updatedAt(),
});

/** User-owned: each user has exactly one personal timer that follows them across rooms. */
export const personalTimers = pgTable("personal_timers", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  config: jsonb("config").$type<TimerConfig>().notNull(),
  state: jsonb("state").$type<TimerState>().notNull(),
  updatedAt: updatedAt(),
});

export type FocusSource = "personal" | "group";

/**
 * One continuous interval in which a user was focusing. Stats are the union of these,
 * so overlapping personal + group focus is never double counted.
 */
export const focusSegments = pgTable(
  "focus_segments",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    source: text("source").$type<FocusSource>().notNull(),
    roomId: text("room_id").references(() => rooms.id, { onDelete: "set null" }),
    runId: text("run_id").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true, precision: 3 }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true, precision: 3 }),
    /** When the phase would end if uninterrupted; caps open segments after a crash. */
    plannedEndAt: timestamp("planned_end_at", { withTimezone: true, precision: 3 }),
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true, precision: 3 }),
  },
  (t) => [
    index("focus_segments_user_time_idx").on(t.userId, t.startedAt),
    index("focus_segments_open_idx").on(t.userId, t.source, t.roomId).where(sql`${t.endedAt} is null`),
  ],
);

/** A completed focus block. Unique per (user, source, run, phase) so it can never be recorded twice. */
export const studySessions = pgTable(
  "study_sessions",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    source: text("source").$type<FocusSource>().notNull(),
    roomId: text("room_id").references(() => rooms.id, { onDelete: "set null" }),
    runId: text("run_id").notNull(),
    phaseIndex: integer("phase_index").notNull(),
    durationMs: integer("duration_ms").notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex("study_sessions_dedupe_uq").on(t.userId, t.source, t.runId, t.phaseIndex),
    index("study_sessions_user_time_idx").on(t.userId, t.endedAt),
  ],
);

/* ────────────────────────────── Tasks & notes (user-owned, private) ────────────────────────────── */

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    subject: text("subject"),
    position: real("position").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("tasks_user_position_idx").on(t.userId, t.position)],
);

export const notes = pgTable(
  "notes",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull().default(""),
    body: text("body").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("notes_user_idx").on(t.userId, t.updatedAt)],
);

/* ────────────────────────────── Chat & safety ────────────────────────────── */

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: id(),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    /** One-level reply: the message this one answers (same room). Kept if the original is deleted. */
    replyToId: text("reply_to_id").references((): AnyPgColumn => chatMessages.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: text("deleted_by").references(() => user.id, { onDelete: "set null" }),
  },
  (t) => [index("chat_messages_room_time_idx").on(t.roomId, t.createdAt)],
);

export const userBlocks = pgTable(
  "user_blocks",
  {
    blockerId: text("blocker_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    blockedId: text("blocked_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.blockerId, t.blockedId] })],
);

export const reports = pgTable(
  "reports",
  {
    id: id(),
    reporterId: text("reporter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    reportedUserId: text("reported_user_id").references(() => user.id, { onDelete: "set null" }),
    roomId: text("room_id").references(() => rooms.id, { onDelete: "set null" }),
    messageId: text("message_id").references(() => chatMessages.id, { onDelete: "set null" }),
    /** Snapshot of the reported message, kept even if it is later deleted. */
    messageBody: text("message_body"),
    reason: text("reason").notNull(),
    details: text("details"),
    status: text("status").$type<"open" | "reviewed" | "dismissed">().notNull().default("open"),
    createdAt: createdAt(),
  },
  (t) => [index("reports_status_idx").on(t.status, t.createdAt)],
);

export type ModerationAction = "kick" | "ban" | "unban" | "mute" | "unmute" | "delete_message" | "promote" | "demote";

export const moderationActions = pgTable(
  "moderation_actions",
  {
    id: id(),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    targetUserId: text("target_user_id").references(() => user.id, { onDelete: "set null" }),
    action: text("action").$type<ModerationAction>().notNull(),
    meta: jsonb("meta"),
    createdAt: createdAt(),
  },
  (t) => [index("moderation_actions_room_idx").on(t.roomId, t.createdAt)],
);

/* ────────────────────────────── Friends, direct invitations & notifications ────────────────────────────── */

export type FriendshipStatus = "pending" | "accepted";

/**
 * One row per pair of users: a pending request from `requesterId` to `addresseeId`, or an
 * accepted (mutual) friendship. `pairKey` is both ids sorted and joined, so a pair can only
 * ever have one row whichever side asked first. Declining, cancelling and removing delete it.
 */
export const friendships = pgTable(
  "friendships",
  {
    id: id(),
    requesterId: text("requester_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    addresseeId: text("addressee_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    pairKey: text("pair_key").notNull().unique(),
    status: text("status").$type<FriendshipStatus>().notNull().default("pending"),
    createdAt: createdAt(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  },
  (t) => [index("friendships_requester_idx").on(t.requesterId), index("friendships_addressee_idx").on(t.addresseeId)],
);

export type RoomInvitationStatus = "pending" | "accepted" | "declined" | "revoked";

/** An in-app invitation for one specific user to join a room (link invites live in room_invites). */
export const roomInvitations = pgTable(
  "room_invitations",
  {
    id: id(),
    roomId: text("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    inviteeId: text("invitee_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: text("status").$type<RoomInvitationStatus>().notNull().default("pending"),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (t) => [
    index("room_invitations_invitee_idx").on(t.inviteeId, t.status),
    // At most one open invitation per person per room.
    uniqueIndex("room_invitations_pending_uq").on(t.roomId, t.inviteeId).where(sql`${t.status} = 'pending'`),
  ],
);

export type NotificationType = "friend_request" | "friend_accepted" | "room_invite";

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: text("type").$type<NotificationType>().notNull(),
    actorId: text("actor_id").references(() => user.id, { onDelete: "cascade" }),
    /** A cancelled/declined request deletes its friendship row, and with it the notification. */
    friendshipId: text("friendship_id").references(() => friendships.id, { onDelete: "cascade" }),
    invitationId: text("invitation_id").references(() => roomInvitations.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_time_idx").on(t.userId, t.createdAt)],
);

/* ────────────────────────────── Relations ────────────────────────────── */

export const roomsRelations = relations(rooms, ({ one, many }) => ({
  owner: one(user, { fields: [rooms.ownerId], references: [user.id] }),
  members: many(roomMembers),
}));

export const roomMembersRelations = relations(roomMembers, ({ one }) => ({
  room: one(rooms, { fields: [roomMembers.roomId], references: [rooms.id] }),
  user: one(user, { fields: [roomMembers.userId], references: [user.id] }),
}));
