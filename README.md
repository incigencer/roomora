<div align="center">

<img src="src/app/icon.svg" width="72" alt="Roomora logo" />

# Roomora

**A little more focused, together.**

A virtual study room platform: study at your own private desk, or join friends in a shared room
where everyone follows one synchronized group timer while each person keeps a timer of their own.

[![CI](https://github.com/incigencer/roomora/actions/workflows/ci.yml/badge.svg)](https://github.com/incigencer/roomora/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Drizzle_ORM-4169E1?logo=postgresql&logoColor=white)
![Socket.IO](https://img.shields.io/badge/realtime-Socket.IO-010101?logo=socketdotio&logoColor=white)
[![License: MIT](https://img.shields.io/badge/license-MIT-7464C4)](LICENSE)

**[▶ Try the live demo](https://roomora.alphanozcan.workers.dev)**

<img src="docs/screenshots/group-room.png" alt="A group study room: shared group timer, personal timer, tasks, participants and chat" width="900" />

</div>

---

## Contents

- [Why Roomora](#why-roomora)
- [Features](#features)
- [Screenshots](#screenshots)
- [How it works](#how-it-works)
- [Engineering highlights](#engineering-highlights)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Running it locally](#running-it-locally)
- [Testing](#testing)
- [Deployment](#deployment)
- [Roadmap](#roadmap)
- [License](#license)

## Why Roomora

Studying alone should feel peaceful. Studying together should feel motivating. Most "study with
me" tools pick one: a solo Pomodoro app, or a video call where everyone is forced onto the same
schedule. Roomora is built around one idea: **two timers.**

- The **Group Timer** belongs to the room. Everyone sees the same countdown, to the second, even if
  they join late, refresh, or open it on a phone.
- The **Personal Timer** belongs to you. You can run a 40-minute session while the room runs
  50/10 Pomodoros, and neither one disturbs the other.

Around that sit the things that make a shared room feel alive without becoming a distraction: a
task list that follows you between rooms, presence ("focusing", "on break"), quiet chat for the
breaks, friends, and invitations.

Roomora is an independent project, inspired by the social-productivity spirit of study-room apps
such as the discontinued Fiveable Rooms, with its own design and code.

## Features

| | |
|---|---|
| **Two independent timers** | A server-authoritative group timer shared by the room, plus each user's own personal timer. Pomodoro, countdown and stopwatch, with presets and custom cycles. |
| **Personal room** | A private desk that always exists for each user: timer, tasks, private notes with autosave, ambience and Focus Mode. |
| **Group rooms** | Public, unlisted or private rooms with a subject, theme, participant cap, a default timer and permissions for who may control it. |
| **Tasks** | Reorderable tasks with subjects and progress that follow you across rooms. Share nothing, only your progress, or your whole list. |
| **Realtime chat** | Message history, one-level replies, an emoji picker, unread badges, smart auto-scroll and rate limiting. |
| **Friends** | Find people by username (emails are never shown), send, accept and decline requests, minimal public profiles. |
| **Invitations** | Revocable, expiring invite links (only a SHA-256 hash of each token is stored) and direct in-app invitations to friends. |
| **Notifications** | An in-app bell for friend requests and room invitations, stored in Postgres so they wait for offline users and pushed live over WebSockets. |
| **Moderation & safety** | Report, block, mute, remove and ban, promote moderators, delete messages. |
| **Dashboard & stats** | Focus time today and this week, completed sessions, a 7-day chart and recent activity, with no double counting. |
| **Ambience** | Rain, waves, fireplace, café and brown noise, generated in the browser with the Web Audio API. |
| **Polish** | Light and dark themes, mobile layouts, keyboard navigation and accessible labels throughout. |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/landing.png" alt="Landing page" /><br /><sub><b>Landing page</b></sub></td>
    <td width="50%"><img src="docs/screenshots/group-room-dark.png" alt="Group room in dark mode" /><br /><sub><b>Dark mode</b>: the same room, seen by another participant</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/invite-friends.png" alt="Inviting friends after creating a room" /><br /><sub><b>Invite friends</b>: an optional step right after creating a room</sub></td>
    <td><img src="docs/screenshots/notifications.png" alt="Notification bell with a room invitation" /><br /><sub><b>Notifications</b>: join a room straight from the bell</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/friends.png" alt="Friends page" /><br /><sub><b>Friends</b>: friends, requests and username search</sub></td>
    <td><img src="docs/screenshots/personal-room.png" alt="Personal room" /><br /><sub><b>Personal room</b>: a private desk with tasks and notes</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/mobile-timers.png" alt="Group room on a phone: timers" width="260" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/mobile-chat.png" alt="Group room on a phone: chat with a reply" width="260" />
</p>

## How it works

```mermaid
flowchart LR
    subgraph Browser
        UI["React UI<br/>(Next.js App Router)"]
        Clock["Server-clock estimate<br/>(NTP-style offset)"]
    end

    subgraph Server["One Node.js process (server.ts)"]
        Next["Next.js<br/>pages · server actions · auth"]
        Hub["RealtimeHub (Socket.IO)<br/>timers · presence · chat"]
        Engine["Pure timer engine<br/>(shared with the client)"]
    end

    DB[("PostgreSQL<br/>Drizzle ORM")]

    UI -- HTTP --> Next
    UI <-- WebSocket --> Hub
    Next --> DB
    Hub --> DB
    Hub --- Engine
    UI --- Engine
    Clock --- UI
```

A single Node process serves both the Next.js app and the Socket.IO server on one port. The
**RealtimeHub** is the only thing allowed to change a timer: clients send *commands* ("start",
"pause", "skip"), the hub validates permissions, applies the command with the shared timer engine,
saves the new state, and broadcasts it to the room.

A timer is never "ticked". Its stored state is a handful of timestamps, and every client derives the
remaining time from it:

```
remaining = phaseDuration − (elapsedMs + (serverNow − phaseStartedAt))
```

Each client estimates its offset from the server clock when it connects, so a late joiner, a
refreshed tab and a phone all render the same second without the server sending anything per
second.

More detail (data model, study-time accounting, security model, scaling) is in
**[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

## Engineering highlights

- **Server-authoritative realtime.** Timer commands are serialized per timer with an in-process
  mutex and carry a version number, so two people pressing "pause" at the same moment can't corrupt
  the state, and repeated commands are idempotent. Only state *transitions* are written to the
  database, never ticks. Phase boundaries are scheduled on the server and re-armed after a restart.
- **No double-counted study time.** Focus time is the *union* of time intervals, so running the group
  and personal timers at once, or having two tabs open, counts the overlap once. Completed sessions
  are protected by a unique constraint so they can never be recorded twice.
- **Safe, additive database migrations.** Versioned SQL migrations run automatically at boot under
  a Postgres advisory lock. A test builds a database with the previous migrations, fills it with
  data, applies the new one, and checks nothing was lost.
- **Security by default.** Every query is scoped by the signed-in user from the session cookie. IDs
  from the client are never trusted for ownership. Invite tokens are stored only as SHA-256 hashes.
  Row-level security locks the tables away from the hosting provider's public API. Emails are never
  shown to other users. Chat is rate-limited, and blocking or banning is enforced on the server.
- **Tested like a product.** 48 unit and integration tests run against a real in-memory Postgres
  (PGlite). 7 Playwright end-to-end tests drive several real browser users at once, for example two
  people in a private room checking that they see the same countdown while each runs a different
  personal timer.
- **Built to run small.** The whole app (web server, realtime and timers) runs in one small
  container next to a managed Postgres. Measured under the full end-to-end suite, it peaks at about
  420 MB of memory.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Next.js 16 (App Router, server actions), Tailwind CSS 4, Radix UI, Lucide icons |
| Realtime | Socket.IO, served by a custom Node server (`server.ts`) next to Next.js |
| Backend | TypeScript (strict), Better Auth (email and password sessions) |
| Database | PostgreSQL with Drizzle ORM and versioned SQL migrations; embedded PGlite for local development and tests |
| Testing | Vitest (unit and integration), Playwright (end-to-end, multi-user) |
| Tooling | ESLint, GitHub Actions CI |
| Hosting | Cloudflare Workers and Containers (app), Supabase (managed Postgres) |

## Project structure

```
roomora/
├── server.ts                 # Entry point: one HTTP server for Next.js and Socket.IO
├── src/
│   ├── app/                  # Next.js routes (App Router)
│   │   ├── (auth)/           #   sign-in, sign-up, password reset
│   │   ├── (app)/            #   signed-in area: dashboard, rooms, friends, settings, profiles
│   │   ├── api/              #   auth handler and health check
│   │   └── actions.ts        #   server actions (the app's write API)
│   ├── components/           # React components, grouped by feature
│   │   ├── room/             #   group and personal rooms, chat, emoji picker, invites
│   │   ├── timer/            #   timer face, controls and settings
│   │   ├── friends/          #   friends page and friend picker
│   │   └── ui/               #   small design-system primitives (button, dialog, toast…)
│   ├── lib/                  # Code shared by browser and server
│   │   ├── timer/engine.ts   #   the pure timer engine
│   │   ├── stats/            #   interval maths for study-time accounting
│   │   └── realtime/         #   socket client, room hooks and shared event types
│   └── server/               # Server-only code
│       ├── realtime/hub.ts   #   RealtimeHub: timer commands, presence, chat
│       ├── db/schema.ts      #   database schema (Drizzle)
│       ├── rooms.ts          #   data access for rooms, members and invite links
│       ├── tasks.ts          #   data access for tasks and notes
│       ├── focus.ts          #   study-time accounting
│       ├── social.ts         #   friends, direct invitations, notifications
│       └── auth.ts, env.ts   #   authentication and validated configuration
├── drizzle/                  # Versioned SQL migrations
├── tests/
│   ├── unit/                 # Vitest: engine, accounting, access control, migrations…
│   └── e2e/                  # Playwright: multi-user browser flows
├── docs/                     # Architecture, development, deployment and integration guides
└── scripts/                  # Migration runner, secret generator, icon generator
```

## Running it locally

You need **Node.js 20.9 or newer**. No database install is needed: local development uses an
embedded Postgres.

```bash
git clone https://github.com/incigencer/roomora.git
cd roomora
npm install
npm run dev
```

Open <http://localhost:3000> and create an account. To try the realtime features, open a second
browser (or a private window), create another account and join the same room.

Scripts, environment variables and other details are in
**[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)**.

## Testing

```bash
npm run typecheck   # TypeScript, strict mode
npm run lint        # ESLint
npm test            # 48 unit and integration tests (Vitest, real in-memory Postgres)
npm run test:e2e    # 7 end-to-end tests (Playwright, uses the installed Google Chrome)
```

The end-to-end suite starts the app with a fresh database and drives several real browser users:

- **Personal room:** tasks, a running timer and Focus Mode survive leaving and coming back.
- **Group room:** a private room with a 50-minute group timer. An uninvited user is refused. Two
  members see the same countdown while running 25- and 40-minute personal timers. The owner pauses
  the group timer and both personal timers keep going. A refresh restores everything.
- **Chat:** long conversations stay inside the panel on desktop and mobile. Reading older messages
  isn't interrupted. Replies sync live and survive a refresh. Deleted originals show a placeholder.
  Emoji are inserted at the caret.
- **Friends and invitations:** requests are sent, declined, cancelled, accepted and removed, live on
  both sides. An invitation sent to an offline friend is waiting when they sign in. Declined or
  withdrawn invitations grant nothing.

GitHub Actions runs type checking, linting, the unit tests and a production build on every push.

## Deployment

Roomora runs as one long-lived Node process, so it needs a host that keeps WebSocket connections
open.

- **Production** runs the app's Docker image in a **Cloudflare Container**. A small Cloudflare
  Worker in front of it forwards HTTP and WebSocket traffic to that single instance. Data lives in
  **Supabase** Postgres. The Cloudflare configuration is kept on the `cloudflare-deploy` branch.
- **Any other host with persistent WebSockets** works too: the repository includes a `Dockerfile`
  and a Render Blueprint (`render.yaml`), with a step-by-step guide in
  **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**.

Migrations apply automatically on boot, and production refuses to start if required configuration
is missing.

Roomora can also be offered inside a partner platform through a standard OIDC sign-in; see
**[docs/NEWPREP_INTEGRATION.md](docs/NEWPREP_INTEGRATION.md)**.

## Roadmap

- [x] Personal and group rooms with two independent timers
- [x] Tasks, notes, ambience, stats and dark mode
- [x] Realtime chat with replies and emoji
- [x] Friends, direct invitations and in-app notifications
- [ ] Admin view for reviewing reports
- [ ] Horizontal scaling (Socket.IO Redis adapter and a distributed lock for timer commands)
- [ ] Uploaded profile pictures
- [ ] Sign-in through partner platforms (OIDC), once the partner side is ready

## License

Roomora is released under the [MIT License](LICENSE). © 2026 İnci Gencer.

---

<div align="center"><sub>Built with care for everyone who studies better with a little company.</sub></div>
