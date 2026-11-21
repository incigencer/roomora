import type { TimerCommand, TimerConfig, TimerState } from "@/lib/timer/engine";

export type PresenceStatus = "focusing" | "break" | "idle" | "away";
export type TaskVisibility = "private" | "progress" | "tasks";
export type RoomRole = "owner" | "moderator" | "member";

export interface TimerSnapshot {
  config: TimerConfig;
  state: TimerState;
}

export interface PublicUser {
  id: string;
  displayName: string;
  username: string;
  avatarColor: string;
  image: string | null;
}

export interface PresenceEntry extends PublicUser {
  role: RoomRole;
  status: PresenceStatus;
  /** Personal timer summary (status only — never the user's tasks unless shared). */
  personal: { status: TimerState["status"]; phase: TimerState["phase"]; endsAt: number | null } | null;
  /** Shared according to the user's task-visibility preference. */
  progress: { done: number; total: number } | null;
  tasks: { id: string; title: string; done: boolean }[] | null;
}

/** Preview of the message a reply answers. `body` is null once the original was deleted. */
export interface ChatReplyRef {
  id: string;
  body: string | null;
  author: { id: string; displayName: string };
}

export interface ChatMessageDTO {
  id: string;
  roomId: string;
  body: string;
  createdAt: number;
  author: PublicUser;
  replyTo: ChatReplyRef | null;
}

export interface RoomSnapshot {
  roomId: string;
  timer: TimerSnapshot;
  presence: PresenceEntry[];
  messages: ChatMessageDTO[];
  me: { role: RoomRole; canControlTimer: boolean; canModerate: boolean; mutedUntil: number | null };
  blockedUserIds: string[];
  serverNow: number;
}

export type Ack<T = undefined> = (res: { ok: true; data: T } | { ok: false; error: string }) => void;

export interface ClientToServerEvents {
  "time:sync": (ack: (serverNow: number) => void) => void;
  "room:join": (p: { roomId: string }, ack: Ack<RoomSnapshot>) => void;
  "room:leave": (p: { roomId: string }) => void;
  "presence:away": (p: { away: boolean }) => void;
  "group:command": (p: { roomId: string; command: TimerCommand }, ack: Ack<TimerSnapshot>) => void;
  "personal:get": (ack: Ack<TimerSnapshot>) => void;
  "personal:command": (p: { command: TimerCommand }, ack: Ack<TimerSnapshot>) => void;
  "chat:send": (p: { roomId: string; body: string; replyToId?: string | null }, ack: Ack<ChatMessageDTO>) => void;
  "chat:delete": (p: { roomId: string; messageId: string }, ack: Ack) => void;
}

export interface ServerToClientEvents {
  "group:state": (p: { roomId: string; timer: TimerSnapshot; by: string | null; serverNow: number }) => void;
  "personal:state": (p: { timer: TimerSnapshot; serverNow: number }) => void;
  "presence:update": (p: { roomId: string; entry: PresenceEntry }) => void;
  "presence:leave": (p: { roomId: string; userId: string }) => void;
  "chat:message": (m: ChatMessageDTO) => void;
  "chat:deleted": (p: { roomId: string; messageId: string }) => void;
  "room:removed": (p: { roomId: string; reason: "kicked" | "banned" | "deleted" }) => void;
  "room:updated": (p: { roomId: string }) => void;
  "room:role": (p: { roomId: string; role: RoomRole; canControlTimer: boolean; canModerate: boolean; mutedUntil: number | null }) => void;
  "blocks:update": (p: { blockedUserIds: string[] }) => void;
  "phase:completed": (p: { scope: "group" | "personal"; roomId?: string; phase: TimerState["phase"] }) => void;
  /** Friends, requests, invitations or notifications changed for this user: refetch. */
  "social:changed": () => void;
}

export const CHAT_MAX_LENGTH = 500;
/** Characters of the original message shown in a reply preview. */
export const REPLY_PREVIEW_LENGTH = 140;
