import type { Prisma, PrismaClient } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  discoveryFeeds,
  fetchDiscoveryFeed,
  type DiscoveryRow,
  type DiscoveryScope,
} from "./providers/discoveryLab";
import { getSportsDataPlayerIds } from "./providers/playerIds";
import { recordSyncHealth } from "./syncHealth";

export const DISCOVERY_LAB_SOURCE = "sportsdataio-discovery-lab";

type PlayerIdentity = {
  externalPlayerId: string;
  sleeperId: string | null;
  sportsDataId: string | null;
};

const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null;
const sportsDataId = (row: DiscoveryRow) => Number.isSafeInteger(row.PlayerID) && Number(row.PlayerID) > 0
  ? String(row.PlayerID) : null;

export function matchDiscoveryPlayers(
  players: PlayerIdentity[],
  directory: DiscoveryRow[],
  crosswalk: Awaited<ReturnType<typeof getSportsDataPlayerIds>>,
) {
  const published = new Set(directory.map(sportsDataId));
  const existingOwners = new Set(players.map((player) => player.sportsDataId));
  const bySleeperId = new Map<string, Set<string>>();
  const bySportsDataId = new Map<string, Set<string>>();
  for (const { sleeperId, sportsDataId } of crosswalk) {
    if (!published.has(sportsDataId)) continue;
    const sportsDataIds = bySleeperId.get(sleeperId) ?? new Set();
    sportsDataIds.add(sportsDataId);
    bySleeperId.set(sleeperId, sportsDataIds);
    const sleeperIds = bySportsDataId.get(sportsDataId) ?? new Set();
    sleeperIds.add(sleeperId);
    bySportsDataId.set(sportsDataId, sleeperIds);
  }
  return players.flatMap((player) => {
    if (!player.sleeperId || player.sportsDataId) return [];
    const ids = bySleeperId.get(player.sleeperId);
    if (ids?.size !== 1) return [];
    const [id] = ids;
    if (existingOwners.has(id) || bySportsDataId.get(id)?.size !== 1) return [];
    return [{ externalPlayerId: player.externalPlayerId, sportsDataId: id }];
  });
}

const PROJECTION_STATS = {
  PassingAttempts: "pass_att",
  PassingCompletions: "pass_cmp",
  PassingInterceptions: "pass_int",
  PassingSacks: "pass_sack",
  PassingTouchdowns: "pass_td",
  RushingAttempts: "rush_att",
  RushingYards: "rush_yd",
  RushingTouchdowns: "rush_td",
  ReceivingTargets: "rec_tgt",
  Receptions: "rec",
  ReceivingTouchdowns: "rec_td",
  Fumbles: "fum",
  FumblesLost: "fum_lost",
  FieldGoalsAttempted: "fga",
  FieldGoalsMade: "fgm",
  FieldGoalsMade0to19: "fgm_0_19",
  FieldGoalsMade20to29: "fgm_20_29",
  FieldGoalsMade30to39: "fgm_30_39",
  FieldGoalsMade40to49: "fgm_40_49",
  FieldGoalsMade50Plus: "fgm_50p",
  ExtraPointsMade: "xpm",
  PointsAllowed: "pts_allow",
  DefensiveTouchdowns: "def_td",
  InterceptionReturnTouchdowns: "pass_int_td",
  Interceptions: "int",
  FumblesRecovered: "fum_rec",
  FumbleReturnTouchdowns: "def_fum_td",
  Sacks: "sack",
  Safeties: "safe",
  AverageDraftPosition: "adp_std",
  AverageDraftPositionPPR: "adp_ppr",
  AverageDraftPosition2QB: "adp_2qb",
};

function projectionRow(
  row: DiscoveryRow,
  ids: Map<string, string>,
  defense: boolean,
  season: number,
  week: number,
): Prisma.PlayerProjectionCreateManyInput | null {
  const team = text(row.Team);
  const position = defense ? "DEF" : text(row.Position);
  const id = sportsDataId(row);
  const externalPlayerId = defense ? team : id ? ids.get(id) : null;
  if (!externalPlayerId || !position || !["QB", "RB", "WR", "TE", "K", "DEF"].includes(position)) return null;
  const stats: Record<string, number> = {};
  for (const [field, key] of Object.entries(PROJECTION_STATS)) {
    const value = number(row[field]);
    if (value != null) stats[key] = value;
  }
  const extraPointAttempts = number(row.ExtraPointsAttempted);
  if (extraPointAttempts != null && stats.xpm != null) {
    stats.xpmiss = Math.max(0, extraPointAttempts - stats.xpm);
  }
  return {
    source: DISCOVERY_LAB_SOURCE,
    season,
    week,
    externalPlayerId,
    position,
    nflTeam: team,
    gamesProjected: number(row.Games ?? row.Played),
    stats,
  };
}

export async function syncDiscoveryLab(
  scope: DiscoveryScope,
  client: PrismaClient = prisma,
) {
  const feeds = discoveryFeeds(scope);
  const healthKey = `discovery-lab:${scope.type}:${feeds[0].scope}`;
  const result = {
    source: DISCOVERY_LAB_SOURCE,
    scope: feeds[0].scope,
    feeds: {} as Record<string, number>,
    errors: {} as Record<string, string>,
    playersLinked: 0,
    projections: 0,
  };
  const payloads = new Map<string, DiscoveryRow[]>();

  try {
    for (const feed of feeds) {
      let payload: DiscoveryRow[];
      try {
        payload = await fetchDiscoveryFeed(feed.path);
      } catch (error) {
        result.errors[feed.feed] = error instanceof Error ? error.message : "Unknown feed error";
        continue;
      }
      const data = { payload, fetchedAt: new Date() };
      await client.discoveryLabFeed.upsert({
        where: { feed_scope: { feed: feed.feed, scope: feed.scope } },
        create: { feed: feed.feed, scope: feed.scope, ...data },
        update: data,
      });
      payloads.set(feed.feed, payload);
      result.feeds[feed.feed] = payload.length;
    }

    const directory = payloads.get("Players");
    if (directory?.length) {
      const [players, crosswalk] = await Promise.all([
        client.player.findMany({ select: { externalPlayerId: true, sleeperId: true, sportsDataId: true } }),
        getSportsDataPlayerIds(),
      ]);
      const links = matchDiscoveryPlayers(players, directory, crosswalk);
      for (let start = 0; start < links.length; start += 100) {
        const updates = await client.$transaction(links.slice(start, start + 100).map(({ externalPlayerId, sportsDataId }) =>
          client.player.updateMany({ where: { externalPlayerId, sportsDataId: null }, data: { sportsDataId } }),
        ));
        result.playersLinked += updates.reduce((sum, update) => sum + update.count, 0);
      }
    }

    if ((scope.type === "season" || scope.type === "week") && scope.season.endsWith("REG")) {
      const [playerFeed, defenseFeed] = scope.type === "season"
        ? ["PlayerSeasonProjectionStats", "FantasyDefenseProjectionsBySeason"]
        : ["PlayerGameProjectionStatsByWeek", "FantasyDefenseProjectionsByGame"];
      const playerRows = payloads.get(playerFeed);
      const defenseRows = payloads.get(defenseFeed);
      if (playerRows && defenseRows) {
        const players = await client.player.findMany({
          where: { sportsDataId: { not: null } },
          select: { sportsDataId: true, externalPlayerId: true },
        });
        const ids = new Map(players.flatMap((player) =>
          player.sportsDataId ? [[player.sportsDataId, player.externalPlayerId] as const] : [],
        ));
        const season = Number(scope.season.slice(0, 4));
        const week = scope.type === "week" ? scope.week : 0;
        const projections = [
          ...playerRows.map((row) => projectionRow(row, ids, false, season, week)),
          ...defenseRows.map((row) => projectionRow(row, ids, true, season, week)),
        ].filter((row): row is Prisma.PlayerProjectionCreateManyInput => row !== null);
        const [, inserted] = await client.$transaction([
          client.playerProjection.deleteMany({ where: { source: DISCOVERY_LAB_SOURCE, season, week } }),
          client.playerProjection.createMany({ data: projections, skipDuplicates: true }),
        ]);
        result.projections = inserted.count;
      }
    }

    await recordSyncHealth(healthKey, Object.keys(result.errors).length === 0, undefined, client);
    return result;
  } catch (error) {
    await recordSyncHealth(healthKey, false, undefined, client).catch(console.error);
    throw error;
  }
}
