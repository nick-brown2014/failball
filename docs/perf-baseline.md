# F5 local page latency baseline

Production Next.js build (15.3.6), Node 22, Chromium desktop (1440×900),
Postgres 16 on loopback, and the release-gate fixture (two teams, three players,
and one matchup). Measured locally in milliseconds from full page navigation
to the named data-dependent heading becoming visible.

| Page (readiness marker) | Cold (ms) | Warm median (ms) | Warm range (ms) |
| --- | ---: | ---: | ---: |
| Draft (Draft lobby) | 248 | 114 | 109–122 |
| Team (Weekly Lineup) | 329 | 67 | 59–87 |
| Waivers (Your Pending Claims) | 232 | 109 | 105–114 |
| Standings (Standings) | 293 | 61 | 58–122 |

Cold is the first navigation to each page on a fresh server and Chromium
context, after player ingestion and credentials login; startup, ingestion,
and login are excluded. Warm is the median of five immediately repeated full
navigations in the same context and server. The fake feed observed zero
full-player-list requests during the measured reads, cold and warm.

Reproduce after building and migrating the disposable browser database as
described in the [README](../README.md): run
`npx tsx tests/browser/baseline.ts` with ports 3145 and 3146 free. These
fixture timings are a repeatable local reference, not production percentiles.
