# Failball

Failball is a reverse fantasy football application: NFL players earn fantasy
points for poor performance, such as interceptions, sacks, fumbles, missed
kicks, drops, and other negative outcomes. League members draft the players
they expect to struggle and compete to post the highest score.

## Stack

- Next.js 15, React 19, TypeScript, and Tailwind CSS v4
- PostgreSQL with Prisma
- NextAuth.js credentials authentication
- Resend email delivery
- Vercel hosting and scheduled jobs
- Vitest for unit tests and Playwright for browser monitoring

## Features

- League creation, invitations, settings, and standings
- Snake and auction drafts with realtime updates
- Rosters, weekly lineups, and automatic player locks at NFL kickoff
- Weekly schedules, live matchup scoring, playoffs, and season history
- Trade proposals, counteroffers, voting, commissioner review, and transaction history
- Rolling or FAAB waivers, free agency, and roster validation
- Commissioner controls for league, roster, trade, and schedule administration
- Email notifications for trade events and waiver results, with a per-user preference

## Local development

1. Copy `.env.example` to `.env` and provide the documented values.
2. Install dependencies:

   ```bash
   npm install
   ```

3. Generate Prisma Client and apply database migrations:

   ```bash
   npx prisma generate
   npx prisma migrate dev
   ```

4. Seed the database:

   ```bash
   npm run db:seed
   ```

5. Start the development server:

   ```bash
   npm run dev
   ```

The application is available at `http://localhost:3000`.

## Testing and builds

```bash
npm test
npx tsc --noEmit
npm run build
```

To watch browser console, page, and network errors while the development server
is running:

```bash
npm run monitor
npm run monitor:headed
```

## NFL data pipeline

Provider adapters in `src/lib/nfl/` ingest schedules, player metadata, live
play-by-play, historical stats, and charting data. Derived weekly statistics
feed the scoring engine and matchup records. Live score updates are published
to signed-in clients through the `/api/live/stream` Server-Sent Events route.

Vercel schedules the production jobs defined in `vercel.json`:

| Route | Schedule | Purpose |
| --- | --- | --- |
| `/api/sync/schedule` | Daily at 09:00 UTC | Refresh the NFL schedule |
| `/api/sync/players` | Daily at 09:30 UTC | Refresh players and injuries |
| `/api/sync/live` | Every minute | Ingest live games and recompute scores |
| `/api/sync/charting` | Tuesdays at 08:00 UTC | Reconcile charting-only statistics |
| `/api/sync/finalize` | Daily at 10:00 UTC | Finalize completed weeks and standings |
| `/api/sync/waivers` | Daily at 11:00 UTC | Process eligible league waiver claims |

Sync endpoints require `CRON_SECRET` through the Vercel bearer token or
`x-cron-secret` header. The stats backfill route is available for historical
re-derivation and audits but is not scheduled in `vercel.json`.

After applying migrations, run `POST /api/sync/players` once before serving
traffic on a new database. Player lookup uses only ingested rows, with a
60-second per-process cache. Failed refreshes leave the last successful
directory available; an unpopulated database returns an empty directory and
does not fall back to Sleeper.

`GET /api/sync/health?season=2026&week=1` (cron auth) reports these independently:

- **Players:** missing until the first successful ingestion, stale after 30
  hours, and the last attempt can fail while the last good snapshot is still fresh.
- **Live feed:** for games that should be polled, the last successful read
  becomes stale after three minutes. A successful but unchanged feed for five
  minutes is flagged as stalled; stoppages and halftime can also trigger it.
- **Delivery:** the configured webhook reports failure on transport or non-2xx
  errors and lag when a produced update has gone unacknowledged for a minute.
  This measures webhook acceptance, not browser receipt; `local_only` means
  no hosted transport is configured.
- **Reconciliation:** the weekly charting job reports pending, failed, or
  succeeded independently of live ingestion and webhook delivery.

## Redraft release gate

The CI gate runs the Vitest database suites and the Playwright journeys on a
local Postgres service. To reproduce locally, use a disposable Postgres instance
on port 5433 and create separate `failball_vitest` and `failball_e2e` databases:

```sh
export DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:5433/failball_vitest?schema=public'
export DIRECT_URL="$DATABASE_URL" TEST_DATABASE_URL="$DATABASE_URL"
npx prisma migrate deploy
npm test

export F5_DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:5433/failball_e2e?schema=public'
DATABASE_URL="$F5_DATABASE_URL" DIRECT_URL="$F5_DATABASE_URL" npx prisma migrate deploy
npx playwright install chromium
npm run test:browser
```

The browser gate reseeds the test league, runs the real app with its credentials
login, and serves deterministic NFL responses over loopback (ports 3145–3146).
It runs join/draft, lineup/kickoff, claim/trade, and score/finalize on Chromium
at desktop and 390px. Set `F5_PRODUCTION=1` after building to use `next start`
as CI does. Never point these commands at a shared or production database.
See [the latency baseline](docs/perf-baseline.md) for the local measurement.

## Project layout

- `src/app/` — application pages and API route handlers
- `src/lib/` — domain services for scoring, drafts, trades, waivers, NFL data,
  realtime events, scheduling, roster rules, history, and transactions
- `prisma/schema.prisma` — PostgreSQL data model
- `prisma/migrations/` — database migrations
- `tests/` — Vitest unit tests
- `docs/IMPLEMENTATION_PLAN.md` — architecture and implementation history
