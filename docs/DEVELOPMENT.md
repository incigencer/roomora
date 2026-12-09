# Development guide

## Requirements

- **Node.js 20.9 or newer** (developed on Node 26)
- **Google Chrome**, only for the end-to-end tests

No database install is needed. Without `DATABASE_URL`, Roomora uses **PGlite**, a full Postgres
build that runs inside the Node process.

## Getting started

```bash
git clone https://github.com/incigencer/roomora.git
cd roomora
npm install
cp .env.example .env   # optional: the defaults work for local development
npm run dev
```

Open <http://localhost:3000> and create an account. Migrations run automatically on start.

- The embedded database lives in `~/.roomora/roomora/pglite`. Delete that folder to start over. It
  is kept outside the project because the Next.js file watcher would otherwise reload pages on
  every database write.
- To use a real Postgres instead, set `DATABASE_URL`.
- Password-reset emails are printed to the server console unless an email provider is configured.
- To try the realtime features, use two browsers (or a normal and a private window) with two
  accounts in the same room.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server (Next.js and realtime), restarting when server code changes |
| `npm run build` | Production build |
| `npm start` | Production server (run `npm run build` first) |
| `npm run typecheck` | TypeScript type checking |
| `npm run lint` | ESLint |
| `npm test` | Unit and integration tests (Vitest, real in-memory Postgres) |
| `npm run test:e2e` | End-to-end tests (Playwright, uses the installed Google Chrome) |
| `npm run db:generate` | Generate a new SQL migration after editing `src/server/db/schema.ts` |
| `npm run db:migrate` | Apply migrations without starting the server |
| `npm run secret` | Print a random value for `BETTER_AUTH_SECRET` |

## Environment variables

[`.env.example`](../.env.example) has the full annotated list. None are needed for local
development.

| Variable | Required | Purpose |
|---|---|---|
| `ROOMORA_URL` | production* | Public URL of the app (*on Render, `RENDER_EXTERNAL_URL` is used automatically) |
| `BETTER_AUTH_SECRET` | **production** | Session signing secret, 32+ characters (`npm run secret`) |
| `DATABASE_URL` | **production** | PostgreSQL connection string (Supabase: Session pooler, port 5432) |
| `DATABASE_SSL_CA` | no | CA certificate (PEM) to verify the database's TLS certificate |
| `PORT` | no | Defaults to 3000 |
| `RESEND_API_KEY`, `EMAIL_FROM` | no | Sends password-reset emails; without them, reset is turned off in production |
| `ROOMORA_REQUIRE_EMAIL_VERIFICATION` | no | `true` to require a verified email before signing in |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | no | Enables "Continue with Google" |
| `NEWPREP_OIDC_*`, `NEWPREP_FRAME_ANCESTORS` | no | Partner sign-in; see the [integration guide](NEWPREP_INTEGRATION.md) |

If a required variable is missing in production, the server refuses to start and names it.
Secrets belong in `.env` (git-ignored) or the hosting dashboard, never in the repository.

## Changing the database

1. Edit `src/server/db/schema.ts`.
2. Run `npm run db:generate`. This writes a new SQL file to `drizzle/`.
3. Read the generated SQL. Changes must be additive (new tables, nullable or defaulted columns),
   because production applies them to a database that already has user data.
4. If you add a table, enable row-level security for it at the end of the migration, like the
   existing ones.
5. Extend `tests/unit/migration.test.ts` if the change touches existing tables.

Migrations are applied automatically on the next start.

## Tests

```bash
npm test            # fast: about 10 seconds
npm run test:e2e    # slower: starts the app with a fresh database, a few minutes
```

- **Unit and integration tests** (`tests/unit/`) run against PGlite, so they exercise real SQL,
  constraints and migrations.
- **End-to-end tests** (`tests/e2e/`) start the dev server on port 3210 with an empty database and
  drive several browser users at once. To run them against an already running server (for example
  a production build), set `E2E_BASE_URL`. To use Playwright's bundled Chromium instead of Chrome,
  run `npx playwright install chromium` and set `E2E_CHANNEL=chromium`.

## Code conventions

- **TypeScript strict mode** everywhere. Types shared by the browser and the server (socket events,
  DTOs) live in `src/lib/realtime/types.ts`.
- **Server-only code** lives in `src/server/`. Pages are server components that load their initial
  data on the server. Client components only import *types* from `src/server/`, and all writes go
  through the server actions in `src/app/actions.ts`, which check the session first.
- **Authorization happens on the server.** Every action and socket handler gets the user from the
  session and checks membership and roles itself.
- **Accessibility:** interactive elements have accessible names, and the end-to-end tests select
  elements by role and label, so missing labels break the tests.
