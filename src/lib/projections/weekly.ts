import { GameStatus, type Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { nflTeamForPlayer, type LockGame } from "@/lib/lineup/locking";
import type { FailballPlayer } from "@/lib/players";
import {
  computeScoreWithBreakdown,
  roundPoints,
  type ScoreBreakdownEntry,
} from "@/lib/scoring/computeScore";
import type { ProjectionBasis, ProjectionConfidence } from "./blend";
import { getProjectedScores, type ProjectedPlayerScore } from "./service";
import { translateProjection, type ProjectionCoverage } from "./translate";

export type ProjectionFreshness = "fresh" | "stale" | "missing";
export type WeeklyProjectionGrain = "WEEKLY" | "SEASON_AVG" | "BYE" | "NONE";
export type WeeklyGameStatus = "SCHEDULED" | "IN_PROGRESS" | "FINAL" | "BYE" | "NO_SCHEDULE";

export interface WeeklyPlayerCue {
  nflTeam: string | null;
  injuryStatus: string | null;
  gameStatus: WeeklyGameStatus;
  isBye: boolean;
  opponent: string | null;
  kickoff: string | null;
  locked: boolean;
}

export interface WeeklyProjectionSummary {
  points: number | null;
  seasonTotalPoints: number | null;
  seasonAvgPoints: number | null;
  grain: WeeklyProjectionGrain;
  source: string;
  coverage: ProjectionCoverage;
  basis: ProjectionBasis | null;
  confidence: ProjectionConfidence;
  updatedAt: string | null;
  freshness: ProjectionFreshness;
  breakdown: ScoreBreakdownEntry[];
  estimatedFields: string[];
  unprojectedFields: string[];
}

export interface WeeklyPlayerContext {
  cue: WeeklyPlayerCue;
  projection: WeeklyProjectionSummary;
}

const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

export function projectionFreshness(
  updatedAt: string | null | undefined,
  now = new Date(),
): ProjectionFreshness {
  if (!updatedAt) return "missing";
  const parsed = new Date(updatedAt);
  if (Number.isNaN(parsed.getTime())) return "missing";
  return now.getTime() - parsed.getTime() > STALE_AFTER_MS ? "stale" : "fresh";
}

export function buildWeeklyPlayerCue(
  externalPlayerId: string,
  player: Pick<FailballPlayer, "nflTeam" | "injuryStatus"> | null | undefined,
  games: readonly LockGame[],
  now = new Date(),
): WeeklyPlayerCue {
  const playerMap = player
    ? new Map([[externalPlayerId, { nflTeam: player.nflTeam }]])
    : new Map<string, { nflTeam: string | null }>();
  const nflTeam = nflTeamForPlayer(externalPlayerId, playerMap);
  const injuryStatus = player?.injuryStatus ?? null;

  if (!nflTeam) {
    return {
      nflTeam: null,
      injuryStatus,
      gameStatus: games.length > 0 ? "NO_SCHEDULE" : "NO_SCHEDULE",
      isBye: false,
      opponent: null,
      kickoff: null,
      locked: false,
    };
  }

  const game = games.find(
    (item) =>
      item.homeTeam.toUpperCase() === nflTeam ||
      item.awayTeam.toUpperCase() === nflTeam,
  );

  if (!game) {
    const isBye = games.length > 0;
    return {
      nflTeam,
      injuryStatus,
      gameStatus: isBye ? "BYE" : "NO_SCHEDULE",
      isBye,
      opponent: null,
      kickoff: null,
      locked: false,
    };
  }

  const isHome = game.homeTeam.toUpperCase() === nflTeam;
  const opponentTeam = isHome ? game.awayTeam : game.homeTeam;
  const locked = game.kickoff <= now || game.status !== GameStatus.SCHEDULED;

  return {
    nflTeam,
    injuryStatus,
    gameStatus: game.status,
    isBye: false,
    opponent: `${isHome ? "vs" : "@"} ${opponentTeam}`,
    kickoff: game.kickoff.toISOString(),
    locked,
  };
}

function numericStats(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, number] =>
        typeof entry[1] === "number" && Number.isFinite(entry[1]),
    ),
  );
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : null;
}

export async function getWeeklyPlayerContexts(options: {
  leagueId: string;
  season: number;
  week: number;
  externalPlayerIds: string[];
  playerMap: ReadonlyMap<string, Pick<FailballPlayer, "nflTeam" | "injuryStatus" | "position">>;
  games?: LockGame[];
  leagueSettings?: Record<string, unknown> | null;
  source?: string;
  now?: Date;
  prismaClient?: Pick<
    Prisma.TransactionClient,
    "leagueSettings" | "playerProjection" | "playerWeekStats" | "player" | "game" | "$queryRaw"
  >;
}): Promise<Map<string, WeeklyPlayerContext>> {
  const {
    leagueId,
    season,
    week,
    externalPlayerIds,
    playerMap,
    source = "rotowire",
    now = new Date(),
    prismaClient = prisma,
  } = options;

  const uniqueIds = [...new Set(externalPlayerIds)];
  const result = new Map<string, WeeklyPlayerContext>();
  if (uniqueIds.length === 0) return result;

  const settings =
    options.leagueSettings ??
    (await prismaClient.leagueSettings.findUnique({ where: { leagueId } }));

  const games =
    options.games ??
    (await prismaClient.game.findMany({
      where: { season, week },
      select: { homeTeam: true, awayTeam: true, kickoff: true, status: true },
    }));

  const [weeklyRows, seasonScores] = await Promise.all([
    week > 0
      ? prismaClient.playerProjection.findMany({
          where: {
            source,
            season,
            week,
            externalPlayerId: { in: uniqueIds },
          },
        })
      : Promise.resolve([]),
    settings
      ? getProjectedScores({
          leagueId,
          season,
          source,
          externalPlayerIds: uniqueIds,
          leagueSettings: settings as Record<string, unknown>,
          prismaClient,
        })
      : Promise.resolve([] as ProjectedPlayerScore[]),
  ]);

  const weeklyById = new Map(weeklyRows.map((row) => [row.externalPlayerId, row]));
  const seasonById = new Map(seasonScores.map((row) => [row.externalPlayerId, row]));

  for (const id of uniqueIds) {
    const player = playerMap.get(id);
    const cue = buildWeeklyPlayerCue(id, player, games, now);
    const seasonProj = seasonById.get(id);
    const weeklyRow = weeklyById.get(id);

    if (cue.isBye) {
      const updatedAt = seasonProj?.updatedAt ?? null;
      result.set(id, {
        cue,
        projection: {
          points: 0,
          seasonTotalPoints: seasonProj?.totalPoints ?? null,
          seasonAvgPoints: seasonProj?.avgPoints ?? null,
          grain: "BYE",
          source: seasonProj?.source ?? source,
          coverage: seasonProj?.coverage ?? "UNPROJECTED",
          basis: seasonProj?.basis ?? null,
          confidence: seasonProj?.confidence ?? "LOW",
          updatedAt,
          freshness: projectionFreshness(updatedAt, now),
          breakdown: [],
          estimatedFields: [],
          unprojectedFields: [],
        },
      });
      continue;
    }

    if (weeklyRow && settings) {
      const rawPos = weeklyRow.position ?? player?.position ?? null;
      const translated = translateProjection({
        stats: numericStats(weeklyRow.stats),
        week: weeklyRow.week,
        position:
          rawPos?.toUpperCase() === "K" || rawPos?.toUpperCase() === "ST"
            ? "K"
            : rawPos,
      });
      if (translated.coverage !== "UNPROJECTED") {
        const scored = computeScoreWithBreakdown(
          translated.perGame,
          settings as Record<string, number | string>,
        );
        const updatedAt = toIso(
          weeklyRow.sourceUpdatedAt ?? weeklyRow.fetchedAt ?? weeklyRow.updatedAt,
        );
        result.set(id, {
          cue,
          projection: {
            points: scored.points,
            seasonTotalPoints: seasonProj?.totalPoints ?? null,
            seasonAvgPoints: seasonProj?.avgPoints ?? null,
            grain: "WEEKLY",
            source: weeklyRow.source,
            coverage: translated.coverage,
            basis: seasonProj?.basis ?? null,
            confidence: seasonProj?.confidence ?? "MEDIUM",
            updatedAt,
            freshness: projectionFreshness(updatedAt, now),
            breakdown: scored.breakdown
              .map((entry) => ({
                ...entry,
                count: roundPoints(entry.count),
                pointsPer: roundPoints(entry.pointsPer),
                points: roundPoints(entry.points),
              }))
              .sort((a, b) => Math.abs(b.points) - Math.abs(a.points)),
            estimatedFields: translated.estimatedFields,
            unprojectedFields: translated.unprojectedFields,
          },
        });
        continue;
      }
    }

    if (seasonProj && seasonProj.avgPoints != null) {
      const updatedAt = seasonProj.updatedAt;
      result.set(id, {
        cue,
        projection: {
          points: seasonProj.avgPoints,
          seasonTotalPoints: seasonProj.totalPoints,
          seasonAvgPoints: seasonProj.avgPoints,
          grain: "SEASON_AVG",
          source: seasonProj.source,
          coverage: seasonProj.coverage,
          basis: seasonProj.basis,
          confidence: seasonProj.confidence,
          updatedAt,
          freshness: projectionFreshness(updatedAt, now),
          breakdown: seasonProj.breakdown,
          estimatedFields: seasonProj.estimatedFields,
          unprojectedFields: seasonProj.unprojectedFields,
        },
      });
      continue;
    }

    result.set(id, {
      cue,
      projection: {
        points: null,
        seasonTotalPoints: seasonProj?.totalPoints ?? null,
        seasonAvgPoints: seasonProj?.avgPoints ?? null,
        grain: "NONE",
        source,
        coverage: "UNPROJECTED",
        basis: null,
        confidence: "LOW",
        updatedAt: null,
        freshness: "missing",
        breakdown: [],
        estimatedFields: [],
        unprojectedFields: [],
      },
    });
  }

  return result;
}
