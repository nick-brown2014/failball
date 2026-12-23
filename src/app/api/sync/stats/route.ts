/**
 * Full-week backfill / re-derivation from the FREE nflverse provider.
 *
 * GET without parameters imports started weeks with incomplete matchups.
 * GET or POST with season and week imports that week; audit=1 only compares.
 */

import { NextResponse, type NextRequest } from "next/server";
import { GameStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import { requireCronAuth } from "@/lib/cron";
import { getBackfillPbpProvider, type NormalizedPlay } from "@/lib/nfl";
import { buildGsisCrosswalk, remapPlayIds } from "@/lib/nfl/backfill";
import { deriveStats } from "@/lib/nfl/derive";
import { deriveAndPersist, upsertPlays } from "@/lib/nfl/ingest";
import { recomputeWeekScores } from "@/lib/scoring/updateMatchups";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const TEAM_ALIASES: Readonly<Record<string, string>> = {
  LA: "LAR",
  JAC: "JAX",
  WSH: "WAS",
  OAK: "LV",
};

function normalizeTeam(team: string) {
  return TEAM_ALIASES[team] ?? team;
}

function teamPair(first: string, second: string) {
  return [normalizeTeam(first), normalizeTeam(second)].sort().join(":");
}

function gameTeams(plays: NormalizedPlay[]) {
  for (const { raw } of plays) {
    if (raw && typeof raw === "object" && "home_team" in raw && "away_team" in raw &&
      typeof raw.home_team === "string" && raw.home_team &&
      typeof raw.away_team === "string" && raw.away_team) {
      return [raw.home_team, raw.away_team];
    }
  }
  return [...new Set(plays.flatMap(({ offenseTeam, defenseTeam }) =>
    [offenseTeam, defenseTeam].filter((team): team is string => Boolean(team)).map(normalizeTeam),
  ))];
}

async function syncWeek(season: number, week: number, auditOnly = false) {
  const provider = getBackfillPbpProvider();
  const plays = await provider.getPlays(season, week);
  const baseResult = { ok: true, provider: provider.name, season, week };
  if (!auditOnly && plays.length === 0) {
    return { ...baseResult, mode: "backfill", games: 0, plays: 0, statLines: 0, matchups: 0, unresolvedIds: 0 };
  }
  const crosswalk = await buildGsisCrosswalk();
  const remapped = remapPlayIds(plays, crosswalk);

  if (auditOnly) {
    const derived = deriveStats(remapped.plays, {
      positionsByPlayerId: Object.fromEntries(
        (
          await prisma.player.findMany({
            where: {
              externalPlayerId: {
                in: [
                  ...new Set(
                    remapped.plays.flatMap((play) =>
                      [play.passerId, play.rusherId, play.receiverId, play.kickerId, play.returnerId].filter(
                        (id): id is string => id != null,
                      ),
                    ),
                  ),
                ],
              },
            },
            select: { externalPlayerId: true, position: true },
          })
        ).map((player) => [player.externalPlayerId, player.position]),
      ),
    });
    const stored = await prisma.playerWeekStats.findMany({ where: { season, week } });
    const storedByPlayer = new Map(stored.map((row) => [row.externalPlayerId, row]));
    const differences = Object.values(derived)
      .map((expected) => {
        const actual = storedByPlayer.get(expected.externalPlayerId);
        if (!actual) {
          return { externalPlayerId: expected.externalPlayerId, missing: true };
        }
        const fields = Object.entries(expected).filter(([key, value]) => {
          if (typeof value !== "number") return false;
          // Charting-only fields never come from PBP.
          if (key === "pcDrop" || key === "pcRouteNotTargeted") return false;
          return (actual as unknown as Record<string, number>)[key] !== value;
        });
        return fields.length > 0
          ? {
              externalPlayerId: expected.externalPlayerId,
              fields: Object.fromEntries(
                fields.map(([key, value]) => [
                  key,
                  { nflverse: value, live: (actual as unknown as Record<string, number>)[key] },
                ]),
              ),
            }
          : null;
      })
      .filter((entry) => entry !== null);

    return {
      ...baseResult,
      mode: "audit",
      plays: remapped.plays.length,
      unresolvedIds: remapped.unresolvedIds.size,
      mismatches: differences,
    };
  }

  // Group plays by game so PlayEvent rows attach to the right Game row.
  const byGame = new Map<string, typeof plays>();
  for (const play of remapped.plays) {
    const list = byGame.get(play.externalGameId) ?? [];
    list.push(play);
    byGame.set(play.externalGameId, list);
  }

  const scheduledGames = await prisma.game.findMany({
    where: { season, week },
    select: { id: true, homeTeam: true, awayTeam: true },
  });
  for (const [externalGameId, gamePlays] of byGame) {
    const [homeTeam = "", awayTeam = ""] = gameTeams(gamePlays);
    const pair = teamPair(homeTeam, awayTeam);
    const existing = homeTeam && awayTeam && scheduledGames.find((game) =>
      teamPair(game.homeTeam, game.awayTeam) === pair,
    );
    const game = existing
      ? await prisma.game.update({
          where: { id: existing.id },
          data: { status: GameStatus.FINAL },
        })
      : await prisma.game.upsert({
          where: { externalGameId },
          create: {
            externalGameId,
            season,
            week,
            homeTeam,
            awayTeam,
            kickoff: new Date(0),
            status: GameStatus.FINAL,
          },
          update: { status: GameStatus.FINAL },
        });
    await upsertPlays(game.id, gamePlays, provider.name);
  }

  const derived = await deriveAndPersist({
    season,
    week,
    plays: remapped.plays,
    source: provider.name,
    isFinal: false,
  });
  const matchups = await recomputeWeekScores({ season, week });

  return {
    ...baseResult,
    mode: "backfill",
    games: byGame.size,
    plays: remapped.plays.length,
    statLines: derived.length,
    matchups: matchups.length,
    unresolvedIds: remapped.unresolvedIds.size,
  };
}

async function findStartedWeeks() {
  const pendingWeeks = await prisma.matchup.findMany({
    where: { isComplete: false },
    select: { season: true, week: true },
    distinct: ["season", "week"],
    orderBy: [{ season: "asc" }, { week: "asc" }],
  });
  if (pendingWeeks.length === 0) return [];

  return prisma.game.findMany({
    where: {
      AND: [
        { OR: pendingWeeks },
        { OR: [
          { kickoff: { lte: new Date() } },
          { status: { in: [GameStatus.IN_PROGRESS, GameStatus.FINAL] } },
        ] },
      ],
    },
    select: { season: true, week: true },
    distinct: ["season", "week"],
    orderBy: [{ season: "asc" }, { week: "asc" }],
  });
}

async function handle(request: NextRequest) {
  const unauthorized = requireCronAuth(request);
  if (unauthorized) return unauthorized;

  const params = request.nextUrl.searchParams;
  const seasonParam = params.get("season");
  const weekParam = params.get("week");
  const auditOnly = params.get("audit") === "1";
  try {
    if (request.method === "GET" && seasonParam === null && weekParam === null && !auditOnly) {
      const pending = await findStartedWeeks();
      const weeks = [];
      for (const { season, week } of pending) {
        weeks.push(await syncWeek(season, week));
      }
      return NextResponse.json({ ok: true, mode: "scheduled", skipped: weeks.length === 0, weeks });
    }

    const season = Number(seasonParam);
    const week = Number(weekParam);
    if (!Number.isInteger(season) || season < 1 || !Number.isInteger(week) || week < 1) {
      return NextResponse.json(
        { error: "season and week query parameters are required" },
        { status: 400 },
      );
    }
    return NextResponse.json(await syncWeek(season, week, auditOnly));
  } catch (error) {
    console.error("sync/stats failed", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 502 },
    );
  }
}

export const GET = handle;
export const POST = handle;
