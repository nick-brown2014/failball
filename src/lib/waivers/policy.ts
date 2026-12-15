import { GameStatus, Prisma, TransactionStatus, TransactionType, WaiverStatus } from "@prisma/client";
import { nflTeamForPlayer } from "@/lib/lineup/locking";
import type { FailballPlayer } from "@/lib/players";
import { RosterMutationError } from "@/lib/roster/mutate";

export const WAIVER_TIME_ZONE = "UTC";
export const WAIVER_CLEAR_HOUR = 11;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function nextWaiverClear(after: Date, day: number): Date {
  const clear = new Date(after);
  clear.setUTCHours(WAIVER_CLEAR_HOUR, 0, 0, 0);
  clear.setUTCDate(clear.getUTCDate() + (day - clear.getUTCDay() + 7) % 7);
  if (clear <= after) clear.setUTCDate(clear.getUTCDate() + 7);
  return clear;
}

// Serialize the ownership/window read and the corresponding write, even when
// there is no roster or claim row yet to lock.
export async function lockLeagueAcquisitions(tx: Prisma.TransactionClient, leagueId: string) {
  await tx.$queryRaw`SELECT "id" FROM "leagues" WHERE "id" = ${leagueId} FOR NO KEY UPDATE`;
}

export interface AcquisitionEligibility {
  ownerTeamId: string | null;
  clearsAt: Date | null;
  reason: "drop" | "game" | "processing" | null;
  claimsOpen: boolean;
}

interface EligibilityInput {
  leagueId: string;
  season: number;
  processDay: number;
  players: ReadonlyMap<string, Pick<FailballPlayer, "nflTeam">>;
  now?: Date;
  resolving?: boolean;
}

export async function acquisitionEligibility(
  db: Prisma.TransactionClient,
  { leagueId, season, processDay, players, now = new Date(), resolving = false }: EligibilityInput,
): Promise<Map<string, AcquisitionEligibility>> {
  const ids = [...players.keys()];
  if (ids.length === 0) return new Map();
  const since = new Date(now.getTime() - WEEK_MS);
  const nflTeams = new Map(ids.map((id) => [id, nflTeamForPlayer(id, players)]));
  const teams = [...new Set([...nflTeams.values()].filter((team): team is string => team !== null))];
  const [rostered, drops, games, pending] = await Promise.all([
    db.rosterSlot.findMany({
      where: { externalPlayerId: { in: ids }, team: { leagueId } },
      select: { externalPlayerId: true, teamId: true },
    }),
    db.transaction.findMany({
      where: {
        leagueId, season, type: TransactionType.DROP, status: TransactionStatus.COMPLETED,
        externalPlayerId: { in: ids }, processedAt: { gte: since },
      },
      select: { externalPlayerId: true, processedAt: true },
    }),
    teams.length ? db.game.findMany({
      where: {
        season,
        AND: [
          { OR: [{ homeTeam: { in: teams } }, { awayTeam: { in: teams } }] },
          { OR: [
            { kickoff: { gte: since, lte: now } },
            { kickoff: { gte: since }, status: { not: GameStatus.SCHEDULED } },
          ] },
        ],
      },
      select: { homeTeam: true, awayTeam: true, kickoff: true },
    }) : [],
    resolving ? [] : db.waiverClaim.findMany({
      where: { leagueId, externalPlayerId: { in: ids }, status: WaiverStatus.PENDING },
      select: { externalPlayerId: true },
    }),
  ]);

  const owners = new Map(rostered.map((slot) => [slot.externalPlayerId, slot.teamId]));
  const queued = new Set(pending.map((claim) => claim.externalPlayerId));
  const latestDrops = new Map<string, Date>();
  const latestKickoffs = new Map<string, Date>();
  function recordLatest(map: Map<string, Date>, key: string, time: Date) {
    const previous = map.get(key);
    if (!previous || time > previous) map.set(key, time);
  }
  for (const drop of drops) recordLatest(latestDrops, drop.externalPlayerId, drop.processedAt);
  for (const game of games) {
    recordLatest(latestKickoffs, game.homeTeam, game.kickoff);
    recordLatest(latestKickoffs, game.awayTeam, game.kickoff);
  }
  return new Map(ids.map((id) => {
    const ownerTeamId = owners.get(id) ?? null;
    const drop = latestDrops.get(id);
    const kickoff = latestKickoffs.get(nflTeams.get(id) ?? "");
    const useDrop = drop && (!kickoff || drop >= kickoff);
    const start = useDrop ? drop : kickoff;
    const clear = start ? nextWaiverClear(start, processDay) : null;
    const claimsOpen = !ownerTeamId && clear !== null && now < clear;
    const processing = !ownerTeamId && queued.has(id);
    return [id, {
      ownerTeamId,
      claimsOpen,
      clearsAt: claimsOpen || processing ? clear : null,
      reason: claimsOpen ? (useDrop ? "drop" : "game") : processing ? "processing" : null,
    }];
  }));
}

export function assertInstantAcquisition(eligibility: AcquisitionEligibility) {
  if (eligibility.ownerTeamId) {
    throw new RosterMutationError("Player is already rostered in this league", "PLAYER_ALREADY_ROSTERED");
  }
  if (eligibility.reason) {
    throw new RosterMutationError(
      eligibility.claimsOpen && eligibility.clearsAt
        ? `Player is on waivers until ${eligibility.clearsAt.toISOString().replace("T", " ").slice(0, 16)} UTC`
        : "Player is waiting for waiver claims to process",
      "PLAYER_ON_WAIVERS",
    );
  }
}
