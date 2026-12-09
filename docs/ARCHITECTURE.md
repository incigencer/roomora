# Architecture

This document explains how Roomora is put together and why. For a quick overview, see the
[README](../README.md).

- [Overview](#overview)
- [The timer engine](#the-timer-engine)
- [The RealtimeHub](#the-realtimehub)
- [Keeping clients in sync](#keeping-clients-in-sync)
- [Data model](#data-model)
- [Study-time accounting](#study-time-accounting)
- [Friends, invitations and notifications](#friends-invitations-and-notifications)
- [Security model](#security-model)
- [Database migrations](#database-migrations)
- [Scaling](#scaling)
- [Design decisions](#design-decisions)

## Overview

```mermaid
flowchart LR
    Browser["Browser<br/>React UI"] -- "HTTP: pages, server actions, auth" --> Next["Next.js"]
    Browser <-- "WebSocket: commands and state" --> Hub["RealtimeHub<br/>(Socket.IO)"]
    subgraph Node["One Node.js process (server.ts)"]
        Next
        Hub
    end
    Next --> DB[("PostgreSQL")]
    Hub --> DB
```

`server.ts` creates one HTTP server. Next.js handles pages, server actions and the auth endpoints;
Socket.IO is attached to the same server and port. The two halves share code (the database layer,
the timer engine, the session check), and server actions can reach the hub through `getHub()` to
push live updates after a write.

## The timer engine

`src/lib/timer/engine.ts` is a **pure** module: no I/O, no clock of its own, no React. The same code
runs on the server (to apply commands) and in the browser (to render).

A timer is never "ticked". Its state is a small record of authoritative values:

| Field | Meaning |
|---|---|
| `status` | `idle`, `running` or `paused` |
| `phase`, `phaseIndex` | Focus or break, and a counter of phases entered in this run |
| `completedFocus` | Focus blocks finished in this run |
| `phaseStartedAt` | Server timestamp when the current running stretch began (empty while paused) |
| `elapsedMs` | Time already spent in this phase before the current run (from earlier pauses) |
| `runId` | Changes on every reset, so stale events can be told apart |
| `version` | Increases with every change; clients ignore anything older than what they have |

Remaining time is *derived*, never stored:

```
remaining = phaseDuration − (elapsedMs + (now − phaseStartedAt))
```

Commands (`start`, `pause`, `resume`, `skip`, `reset`, `configure`) go through one pure function,
`applyCommand`, that turns a state and a timestamp into the next state. That makes the engine easy to test exhaustively (`tests/unit/engine.test.ts`).

## The RealtimeHub

`src/server/realtime/hub.ts` owns everything that has to be live: group and personal timers,
presence and chat.

```mermaid
sequenceDiagram
    participant A as Owner's browser
    participant H as RealtimeHub
    participant DB as PostgreSQL
    participant B as Other members
    A->>H: group:command {type: "pause"}
    H->>H: check membership and permission
    H->>H: acquire per-timer lock
    H->>H: engine.apply(state, pause, serverNow)
    H->>DB: save new state (version + 1)
    H-->>A: group:state
    H-->>B: group:state
    H->>H: reschedule the phase-boundary alarm
```

- **Commands are serialized per timer** with an in-process mutex, so two simultaneous requests are
  applied one after the other. Repeating a command (for example after a reconnect) is harmless.
- **Only transitions are persisted** to `group_timers` and `personal_timers`. Nothing is written
  while a timer simply runs.
- **Phase boundaries are scheduled on the server** at their exact theoretical time. When a focus
  phase ends, the hub moves to the break, records completed sessions and broadcasts the new state.
  After a server restart, running timers are re-armed from the database.
- **Every command is authorized**: membership, bans, and the room's rule for who may control the
  group timer (owner, moderators, or every member).
- **Chat** messages are validated, rate-limited (a few messages per person per 10 seconds), stored,
  and broadcast. Replies are one level deep. When an original message is deleted, replies to it
  show a placeholder instead of breaking.

## Keeping clients in sync

When a socket connects, the client measures the offset between its clock and the server's, NTP
style: it sends several pings, keeps the one with the lowest round-trip time, and assumes the
server's timestamp was taken halfway through. It repeats this every few minutes. The UI then
re-renders `remaining(state, serverNow())` on a short interval while a timer is running.

Because the state contains timestamps rather than a counter, a late joiner, a refreshed tab, a
second tab and a phone all show the same second, and nothing drifts over a long session.

Presence (focusing, on break, idle, away) is kept in memory by the hub and rebuilt when clients
reconnect. It is never stored.

## Data model

The schema lives in `src/server/db/schema.ts`, and the SQL migrations generated from it are in
`drizzle/`.

| Kind | Tables |
|---|---|
| Accounts | `user`, `session`, `account` (one row per sign-in method), `verification` |
| User-owned | `profiles`, `user_preferences`, `personal_timers`, `tasks`, `notes`, `focus_segments`, `study_sessions`, `user_blocks` |
| Room-owned | `rooms`, `room_members`, `room_bans`, `room_invites` (links), `room_invitations` (direct, per person), `chat_messages`, `moderation_actions` |
| Social | `friendships`, `notifications` |
| Shared room state | `group_timers` |
| Safety | `reports` |

A few constraints do real work:

- `friendships.pair_key` is unique, so two people can have only one relationship row, whoever sent
  the request.
- `room_invitations` has a partial unique index on `(room_id, invitee_id)` where the status is
  `pending`, so a person can't be invited to the same room twice at once.
- `study_sessions` is unique per `(user, source, run_id, phase_index)`, so a finished focus phase is
  recorded exactly once.
- `chat_messages.reply_to_id` is a self-reference with `ON DELETE SET NULL`.

## Study-time accounting

- A **focus segment** is one continuous interval in which a user was focusing: either their personal
  timer was in a focus phase, or they were present in a room whose group timer was in a focus phase
  (users can turn the second source off in Settings).
- **Total focus time is the union of a user's segments** (`src/lib/stats/intervals.ts`). If the
  group and personal timers run at once, or two tabs are open, the overlap is counted once.
- Open segments are capped at their planned phase end. Group segments carry a heartbeat, so a crash
  or a closed laptop can't inflate the numbers.
- A **completed session** is a finished focus phase, protected by the unique constraint above.

## Friends, invitations and notifications

All of this is in `src/server/social.ts`.

- **Friend requests** are a single `friendships` row that moves from `pending` to `accepted`. If
  both people send a request to each other, the second one simply accepts the first. Search works on
  usernames only and never returns emails. Blocked users don't see each other, and blocking someone
  ends the friendship.
- **Direct invitations** are tied to one recipient and expire after 7 days. They can be declined by
  the recipient or withdrawn by the sender. Accepting one re-checks everything at that moment: the
  invitation is still pending and not expired, the room still exists, the recipient isn't banned,
  and the inviter is still allowed to invite.
- **Notifications** are rows in Postgres, so anything that arrives while a user is offline is waiting
  when they come back. To deliver them live, the server sends a small `social:changed` event to that
  user's private socket room. The client then refetches its notifications, and it also refetches on
  every reconnect, so nothing is missed in between.

## Security model

- **Authentication** uses Better Auth sessions in HTTP-only cookies. Every server action and socket
  connection resolves the user from the session, and every query is scoped by that user's id. IDs
  sent by the client are never trusted for ownership.
- **Invite links** contain a random token, and only its SHA-256 hash is stored. Links can be revoked
  and can have an expiry date and a use limit.
- **Row-level security** is enabled on every table with no policies. The app connects as the table
  owner, while the hosting provider's public REST API can't read anything.
- **Privacy:** emails are never shown to other users. Tasks are private unless the user chooses to
  share their progress or list.
- **Abuse limits:** chat is rate-limited, pending friend requests are capped, and moderation
  (mute, remove, ban, block, report) is enforced on the server.
- **Configuration is validated at startup** (`src/server/env.ts`). In production the server refuses
  to start without a database URL and a strong auth secret, and it says which one is missing.

## Database migrations

- Migrations are plain, versioned SQL files in `drizzle/`, generated with `drizzle-kit` from the
  schema and reviewed before committing.
- They run automatically when the server starts, under a Postgres **advisory lock**, so two
  processes starting at once can't apply the same migration twice. Running them again is a no-op.
- Changes are **additive** (new tables, nullable columns), so existing data stays intact.
  `tests/unit/migration.test.ts` checks this: it builds a database with the older migrations, fills
  it with data, applies the newest one and verifies that every row survived.

## Scaling

The hub keeps presence and timer alarms in memory, so Roomora is meant to run as **one instance**.
That fits its hosting: production runs a single Cloudflare Container, and the Worker in front of it
always routes to that one instance.

Running several instances would need two additions: the Socket.IO Redis adapter, so broadcasts
reach clients connected to other instances, and a distributed lock for timer commands in place of
the in-process mutex. The pieces that make this possible are already in place: versioned state,
idempotent commands, and alarms that can be rebuilt from the database.

## Design decisions

**Why a custom server instead of serverless functions?** Live timers and presence need long-lived
WebSocket connections and one place that owns the timer state. A single Node process that serves
both Next.js and Socket.IO is the simplest design that does this, and it stays cheap to host.

**Why plain Postgres instead of a backend-as-a-service SDK?** The server already has to be the
source of truth for timers, so the database only needs to be a reliable store. Using standard
Postgres through Drizzle keeps the app portable (Supabase, Neon, RDS or a local server all work),
and PGlite lets the full app and test suite run locally without Docker or cloud accounts.

**Why derive time instead of broadcasting it?** Sending the remaining time every second would cost
bandwidth, drift under load, and break when a tab is in the background. Sending timestamps only on
changes is cheaper, and every client ends up with the same answer.
