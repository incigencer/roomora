# Roomora

**A little more focused, together.**

Roomora is a cozy virtual study room platform. You can study at your own private desk, or join friends in a group room where everyone shares one synchronized **Group Timer** while each person keeps their own independent **Personal Timer**. It is an independent product, inspired by the social-productivity spirit of study-room apps like the discontinued Fiveable Rooms, with its own brand and design.

> Studying alone should feel peaceful. Studying together should feel motivating.

---

## Features

| Area | What works today |
|---|---|
| **Accounts** | Email + password sign-up/sign-in, persistent sessions, sign-out, password reset by email, change password, sign out other devices. Optional Google sign-in. Optional NewPrep sign-in (OIDC), off unless configured. |
| **Personal room** (`/room`) | A private desk that always exists for each user: personal timer, tasks, private notes with autosave, ambience, today's summary, Focus Mode. No chat. |
| **Group rooms** (`/r/:id`) | Create with a name, description, subject, visibility (public / unlisted / private), optional participant cap, theme, default group timer, and whether members may control the timer. |
| **Two independent timers** | A server-authoritative **Group Timer** that every participant sees in sync, plus each user's own **Personal Timer**. Both support Pomodoro, countdown and stopwatch, with presets (25/5, 50/10, 90 min) and custom durations, breaks and cycles. |
| **Tasks** | Create, rename, complete, delete, reorder (drag or menu), optional subject, progress bar, clear completed. Tasks belong to the user and follow them across rooms. Sharing options: *Only me* (default), *Progress*, or *Tasks & progress*. |
| **Realtime** | Group chat (history, Enter to send, unread badge, auto-scroll only when you're at the bottom, one-level replies, emoji picker, rate limits), presence (focusing / on break / idle / away), live personal-timer status and shared task progress. |
| **Invitations** | Public room links; secure, revocable invite links for private/unlisted rooms, with expiry and use limits. Only a SHA-256 hash of each token is stored. Direct in-app invitations to friends (right after creating a room, or from the room's Invite dialog): recipient-specific, expire after 7 days, can be declined or withdrawn. |
| **Friends** (`/friends`) | Find people by username (emails are never shown), send / accept / decline / cancel requests, remove friends, minimal profiles at `/u/<username>`. Blocking someone ends the friendship and hides you from each other. |
| **Notifications** | Bell in the top bar for friend requests, accepted requests and room invitations, with an unread count, actions and "mark as read". Stored in Postgres (so they wait for offline users) and pushed live over the existing socket. |
| **Safety** | Report messages, block users, delete messages, mute, remove or ban participants, promote moderators. No DMs, no video. Emails are never shown to other users. |
| **Dashboard** | Today, this week, completed sessions, tasks done, optional streak, 7-day chart, my rooms with live presence, recent activity, quick actions. |
| **Explore** | Public room directory with search, subject filters and live "studying now" counts. Empty states only, no fake activity. |
| **Ambience** | Rain, ocean waves, fireplace, café murmur and brown noise, generated in the browser with the Web Audio API (no licensed assets needed). Optional official Spotify embed. Nothing autoplays. |
| **Settings** | Display name, username, avatar color, light/dark/system theme, privacy, group-timer accounting, sign-in methods. |

## Tech stack

- **Next.js 16** (App Router) + **React 19** + **TypeScript** + **Tailwind CSS 4**
- **Radix UI** primitives and **Lucide** icons
- **PostgreSQL** via **Drizzle ORM**, with versioned SQL migrations in `drizzle/`. Local development uses an embedded Postgres (**PGlite**), so no install is needed.
- **Better Auth** for accounts: email/password, Google, and generic OIDC for NewPrep
- **Socket.IO** for realtime, served on the same port as Next.js by a small custom server (`server.ts`)
- **Vitest** for unit/integration tests and **Playwright** for end-to-end tests

### Why not Supabase?

The brief allowed "Supabase or an equivalent". Roomora's server-authoritative timers, presence and focus accounting all run in one Node process that owns the timer state. That made a plain Postgres + WebSocket server the simpler fit, and the whole system runs and can be tested locally without Docker or cloud credentials. Any managed Postgres works, including Supabase's own Postgres, Neon or RDS.

---

## Quick start (local development)

Requirements: **Node.js 20.9+** (tested on Node 26). No database install needed.

```bash
git clone https://github.com/incigencer/roomora.git
cd roomora
npm install
cp .env.example .env        # optional for local dev — defaults work
npm run dev
```

Open http://localhost:3000, create an account, and you're in.

- Migrations run automatically on start.
- The embedded dev database lives in `~/.roomora/roomora/pglite`. Delete that folder to reset it. It is kept outside the project because the Next.js file watcher would otherwise reload pages on every database write.
- Password-reset emails are printed to the server console unless `RESEND_API_KEY` is set.
- To use a real Postgres locally, set `DATABASE_URL`.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server (Next.js + realtime) with auto-restart on server changes |
| `npm run build` | Production build |
| `npm start` | Production server (run `npm run build` first) |
| `npm run secret` | Print a random value for `BETTER_AUTH_SECRET` |
| `npm test` | Unit + integration tests (Vitest, real in-memory Postgres) |
| `npm run test:e2e` | End-to-end browser tests (Playwright; uses installed Google Chrome) |
| `npm run typecheck` / `npm run lint` | Type checking / linting |
| `npm run db:generate` | Generate a new SQL migration after editing `src/server/db/schema.ts` |
| `npm run db:migrate` | Apply migrations without starting the server |

## Environment variables

See [`.env.example`](.env.example) for the full annotated list.

| Variable | Required | Purpose |
|---|---|---|
| `ROOMORA_URL` | prod* | Public URL, e.g. `https://roomora.app` (*on Render, `RENDER_EXTERNAL_URL` is used automatically) |
| `BETTER_AUTH_SECRET` | **prod** | Session signing secret, 32+ characters (`npm run secret`) |
| `DATABASE_URL` | **prod** | PostgreSQL connection string (Supabase: Session pooler, port 5432) |
| `DATABASE_SSL_CA` | no | CA certificate (PEM) to verify the database's TLS certificate |
| `PORT` | no | Defaults to 3000 |
| `RESEND_API_KEY`, `EMAIL_FROM` | recommended | Sends password-reset/verification emails; without it, reset is disabled in production |
| `ROOMORA_REQUIRE_EMAIL_VERIFICATION` | no | `true` to require verified email before sign-in |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | no | Enables "Continue with Google" |
| `NEWPREP_OIDC_*`, `NEWPREP_FRAME_ANCESTORS` | no | NewPrep federation. See the [integration guide](docs/NEWPREP_INTEGRATION.md) |

If a required variable is missing in production, the server refuses to start and tells you which one is missing.

---

## Architecture

```
Browser ──HTTP──▶ server.ts ──▶ Next.js (pages, server actions, /api/auth)
   │                 │
   └──WebSocket──────┴──▶ Socket.IO RealtimeHub ──▶ PostgreSQL
                          (timers, presence, chat)
```

- `src/lib/timer/engine.ts`: a **pure timer engine** shared by server and client. A timer is never "ticked". Its state holds the authoritative timestamps (`phaseStartedAt`, `elapsedMs`, `status`, `phase`, `runId`, `version`), and remaining time is *derived* as `duration − (elapsedMs + now − phaseStartedAt)`.
- `src/server/realtime/hub.ts`: the **RealtimeHub**. It owns timer commands, presence and chat, and:
  - serializes commands per timer (an in-process mutex), so simultaneous start/pause requests apply in order; repeated commands are idempotent;
  - persists only **state transitions** (never ticks) to `group_timers` / `personal_timers`;
  - schedules each phase boundary on the server, places it at its exact theoretical time, and re-arms running timers after a restart;
  - checks membership and permission (owner / moderator / "members can control") on every command.
- Clients estimate the server-clock offset (NTP-style) and render `remaining(state, serverNow())`. Late joiners, refreshes, reconnects and multiple tabs all see the same value with no drift.
- `src/server/rooms.ts`, `tasks.ts`, `focus.ts`: the data-access layer. Every query is scoped by the signed-in user's id from the session cookie. Ids sent by the client are never trusted for ownership.
- `src/app/actions.ts`: server actions for CRUD (tasks, notes, rooms, invites, moderation, profile).

### Data model

`drizzle/0000_init.sql` contains all tables, foreign keys, unique constraints and indexes:

| Kind | Tables |
|---|---|
| Accounts & identity | `user`, `session`, `account` (one row per sign-in method; external identities such as Google or NewPrep are `providerId` + stable subject, unique per provider), `verification` |
| User-owned | `profiles`, `user_preferences`, `personal_timers`, `tasks`, `notes`, `focus_segments`, `study_sessions`, `user_blocks` |
| Room-owned | `rooms`, `room_members`, `room_bans`, `room_invites`, `room_invitations` (direct, per-person), `chat_messages` (`reply_to_id` for replies), `moderation_actions` |
| Social | `friendships` (one row per pair: pending request or accepted), `notifications` |
| Shared room state | `group_timers` |
| Safety | `reports` |
| Ephemeral | presence is held in memory by the hub and rebuilt on reconnect; it is never stored |

### Study-time accounting (no double counting)

- A **focus segment** is one continuous interval in which a user was focusing. The source is either their personal timer in a focus phase, or being present in a room while its group timer is in a focus phase (opt-out in Settings).
- **Total focus time is the union of a user's segments.** If the group and personal timers run at once, or two tabs are open, overlapping time is counted **once**.
- Open segments are capped at their planned phase end. Group segments carry a heartbeat, so a crash or a closed laptop can't inflate stats.
- A **completed session** is a finished focus phase, recorded once per `(user, source, runId, phaseIndex)` under a unique constraint, so it can never be recorded twice.

## Testing

```bash
npm test          # 48 unit/integration tests (engine, accounting, access control, invites, friends, direct invitations, notifications, migration upgrade, DB + env config)
npm run test:e2e  # 7 browser tests incl. the mandatory two-timer acceptance flow
```

The end-to-end suite runs the brief's flows against a fresh database with two real browser users:

- **Flow A:** personal room. Tasks, a 25-minute timer and Focus Mode survive leaving and returning.
- **Flows B, C, D:** create a private room with a 50-minute group timer, invite a second user (who is refused without the invite), and check that both see the same countdown. User A runs a 25-minute and user B a 40-minute personal timer. The owner pauses the group timer while both personal timers keep running. User A refreshes and everything is restored. Chat delivery, shared task progress, and presence after disconnect are checked too.
- Unauthenticated redirect and invalid invite handling.
- **Chat:** many messages stay inside the panel (desktop and mobile), reading older messages isn't interrupted, replies sync between two users and survive refresh, a deleted original shows a placeholder, emoji go in at the caret.
- **Friends:** request → decline, request → cancel, request → accept, profile, remove; both sides update live.
- **Direct invitations:** invite an offline friend to a private room while creating it; they find it on their dashboard and in the bell after signing in, joining grants membership; strangers are refused; declined and withdrawn invitations grant nothing.

## Deployment

**Production setup: Render Free + Supabase Free (Postgres only).** The step-by-step guide is in **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**, and `render.yaml` is a ready Blueprint.

**Cloudflare Workers Paid:** see [Cloudflare deployment](docs/CLOUDFLARE.md) for the Worker and container setup.

Roomora runs as **one long-lived Node process**: Next.js plus WebSockets on one port, listening on `0.0.0.0:$PORT`. Any host with persistent WebSockets works (Render, Railway, Fly.io, a VM, or the included `Dockerfile`). **Vercel is not suitable as-is**, because serverless functions can't hold Socket.IO connections.

- Migrations apply automatically and idempotently on boot, under an advisory lock.
- Production refuses to start without `DATABASE_URL`, so no user data ever goes to local files.
- Without an email provider, password reset is disabled and hidden rather than faked.

**Scaling note:** the hub keeps presence and timer scheduling in memory, so run **one instance**. Running several would need a Socket.IO Redis adapter and a distributed lock for timer commands. The code is structured for that (per-timer mutex, versioned state, idempotent commands), but it isn't implemented yet.

## NewPrep integration

Roomora works fully on its own. NewPrep users will be able to enter through a standards-based OIDC handoff ("Study Rooms — powered by Roomora"). The Roomora side is implemented and configurable; it waits for NewPrep's identity-provider details. See **[docs/NEWPREP_INTEGRATION.md](docs/NEWPREP_INTEGRATION.md)**.

## Status: what's done and what isn't

**Done and tested:** everything in the feature table above, including all Phase 1 items and most of Phase 2 (notes, ambience, refined stats, discovery filters, room themes, preferences, dark mode, mobile layouts).

**Not done / limitations:**
- **NewPrep SSO isn't live.** It needs NewPrep's OIDC issuer, client credentials and a decision on `email_verified` claims. The embedded (iframe) mode is configurable but untested against a real NewPrep page.
- **No admin UI for reports yet.** Reports are stored in the `reports` table for review.
- **No direct messages, push or email notifications.** Notifications are in-app only.
- **One instance only** (see the scaling note).
- **Google sign-in, Resend email and the Docker image are implemented but weren't exercised in this environment.** They need real credentials or Docker.
- **The production path was tested against a local Postgres-protocol server, not Supabase itself:** node-postgres, migrations, RLS, and the full e2e suite against the production build.
- **No uploaded avatar images.** Avatars are initials on a chosen pastel color, or the Google profile photo.
