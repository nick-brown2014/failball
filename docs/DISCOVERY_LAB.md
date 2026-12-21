# SportsDataIO Discovery Lab (NFL)

Discovery Lab is an optional supplement to Failball’s NFL data pipeline. The
SportsDataIO enterprise, Sportradar and nflverse play-by-play adapters are
unchanged. Discovery Lab aggregate stats cannot substitute for per-play Failball
scoring. The Fantasy subscription did not authorize the Odds score/schedule
endpoints, so this sync never changes `Game`, `PlayEvent`, or `PlayerWeekStats`.

Set `SDIO_API_KEY` on the server. The default `SDIO_BASE_URL` is
`https://api.sportsdata.io/api/nfl/fantasy/json`. No cron is enabled by default.
Call `GET` or `POST /api/sync/discovery-lab` with `CRON_SECRET` and one scope:

| Query | Manual CLI (with an explicit target database) | Feeds |
| --- | --- | --- |
| `scope=global` | `npm run discovery-lab -- global` | Teams, players (including injury metadata), free agents, fantasy players and IDP, current timeframe |
| `scope=season&season=2025REG` | `npm run discovery-lab -- season 2025REG` | Byes, rookies, standings, season player/defense stats and projections |
| `scope=week&season=2025REG&week=1` | `npm run discovery-lab -- week 2025REG 1` | Player and defense game stats/projections, DFS slates |
| `scope=date&date=2025-09-07` | `npm run discovery-lab -- date 2025-09-07` | DFS slates by date |

Run the existing player sync first to populate Sleeper identities, then run
the global Discovery Lab scope before syncing projections. Discovery Lab fills
missing `Player.sportsDataId` through the DynastyProcess ID crosswalk, skips
conflicts, and does not overwrite Sleeper’s canonical identity or injury status.
The original vendor payloads (including injury and game metadata) remain in
`DiscoveryLabFeed`, keyed by feed and scope; a successful refresh replaces that
snapshot. Regular-season projections for linked players and team defenses also
populate `PlayerProjection` under `sportsdataio-discovery-lab`; default projection
and scoring sources are unchanged. Use `source=sportsdataio-discovery-lab` on the
draft rankings API to select those projections.

Responses include counts and per-feed errors. Successful snapshots are kept
when another feed fails. A partial run reports HTTP 502 (CLI exit 1) and records
the attempt under `discovery-lab:<scope type>:<scope key>` in `SyncHealth`; retry
the same scope to refresh it. A prior normalized projection set is preserved if
one of its two projection feeds fails.

The tested key returned data from all documented Fantasy endpoints except
`FantasyPlayersIDP`, which returned an empty array. Weekly stats and byes
returned data for 2023–2026 regular seasons; 2022 returned HTTP 401. Documented
Odds endpoints returned HTTP 401, and play-by-play is not a Discovery Lab feed.
Coverage depends on the subscription.
