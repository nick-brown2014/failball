import type { DraftType, Position, SlotType } from "@prisma/client";
import type {
  WeeklyPlayerCue,
  WeeklyProjectionSummary,
} from "@/lib/projections/weekly";
import { roundPoints } from "@/lib/scoring/computeScore";
import { resolveDraftOrder } from "./order";
import {
  chooseAutopick,
  chooseRosterSlot,
  compareDraftPlayers,
  DRAFT_POSITION_ORDER,
  type DraftSettings,
} from "./selection";

export interface MockDraftPlayer {
  externalPlayerId: string;
  fullName: string;
  position: Position;
  nflTeam: string | null;
  injuryStatus: string | null;
  rank: number;
  projectedTotalPoints: number | null;
  projectedAvgPoints: number | null;
  lastSeasonTotalPoints: number | null;
  cue?: WeeklyPlayerCue | null;
  projection?: WeeklyProjectionSummary | null;
}

export interface MockDraftConfig {
  draftType: DraftType;
  teamCount: number;
  totalRounds: number;
  userSeat: number;
  userTeamName?: string;
  settings: DraftSettings;
}

export interface MockDraftRosterEntry {
  externalPlayerId: string;
  position: Position;
  slotType: SlotType;
  round: number;
  pickNumber: number;
}

export interface MockDraftTeam {
  id: string;
  name: string;
  seat: number;
  isUser: boolean;
  roster: MockDraftRosterEntry[];
}

export interface MockDraftPick {
  pickNumber: number;
  round: number;
  pickInRound: number;
  teamId: string;
  teamName: string;
  isUser: boolean;
  isAutopick: boolean;
  externalPlayerId: string;
  player: MockDraftPlayer;
}

export interface MockDraftState {
  config: MockDraftConfig;
  status: "IN_PROGRESS" | "COMPLETED";
  currentPick: number;
  currentRound: number;
  teams: MockDraftTeam[];
  picks: MockDraftPick[];
  draftedIds: string[];
  queue: string[];
}

export interface MockDraftTeamRecap {
  teamId: string;
  teamName: string;
  seat: number;
  isUser: boolean;
  picksCount: number;
  startersCount: number;
  benchCount: number;
  projectedSeasonTotal: number;
  projectedWeeklyAvg: number;
  positionCounts: Record<string, number>;
}

export interface MockDraftRecap {
  totalPicks: number;
  userTeam: MockDraftTeamRecap;
  userRankAmongTeams: number;
  userStarters: Array<MockDraftRosterEntry & { player: MockDraftPlayer }>;
  userBench: Array<MockDraftRosterEntry & { player: MockDraftPlayer }>;
  teamStandings: MockDraftTeamRecap[];
}

export function rankMockDraftPool(players: MockDraftPlayer[]): MockDraftPlayer[] {
  return [...players]
    .sort((left, right) => {
      const lp = left.projectedTotalPoints;
      const rp = right.projectedTotalPoints;
      if (lp != null && rp != null && rp !== lp) return rp - lp;
      if (lp != null && rp == null) return -1;
      if (lp == null && rp != null) return 1;
      const ll = left.lastSeasonTotalPoints;
      const rl = right.lastSeasonTotalPoints;
      if (ll != null && rl != null && rl !== ll) return rl - ll;
      if (ll != null && rl == null) return -1;
      if (ll == null && rl != null) return 1;
      return compareDraftPlayers(left, right);
    })
    .map((player, index) => ({ ...player, rank: index + 1 }));
}

export function getTeamOnClock(state: MockDraftState): MockDraftTeam | null {
  if (state.status !== "IN_PROGRESS") return null;
  const resolution = resolveDraftOrder(
    state.currentPick,
    state.config.teamCount,
    state.config.draftType,
  );
  return state.teams.find((team) => team.seat === resolution.orderPosition) ?? null;
}

function chooseBotMockPick(
  available: MockDraftPlayer[],
  team: MockDraftTeam,
  settings: DraftSettings,
  rankedIds: string[],
): MockDraftPlayer | undefined {
  if (available.length === 0) return undefined;

  // Prefer players who fill an open starter slot first, using Failball rank order.
  const starterCandidates = available.filter(
    (player) =>
      chooseRosterSlot(player.position, settings, team.roster) === "STARTER",
  );
  if (starterCandidates.length > 0) {
    const starterSet = new Set(starterCandidates.map((p) => p.externalPlayerId));
    const starterRankings = rankedIds.filter((id) => starterSet.has(id));
    const starterPick = chooseAutopick(
      starterCandidates,
      team.roster,
      settings,
      [],
      starterRankings,
    );
    if (starterPick) return starterPick;
  }

  return chooseAutopick(available, team.roster, settings, [], rankedIds);
}

function applyPickToState(
  state: MockDraftState,
  player: MockDraftPlayer,
  isAutopick: boolean,
): MockDraftState {
  const totalPicks = state.config.teamCount * state.config.totalRounds;
  const resolution = resolveDraftOrder(
    state.currentPick,
    state.config.teamCount,
    state.config.draftType,
  );
  const team = state.teams.find((entry) => entry.seat === resolution.orderPosition);
  if (!team) {
    throw new Error(`No team found at seat ${resolution.orderPosition}`);
  }

  const slotType = chooseRosterSlot(
    player.position,
    state.config.settings,
    team.roster,
  );

  const pick: MockDraftPick = {
    pickNumber: state.currentPick,
    round: resolution.round,
    pickInRound: resolution.pickInRound,
    teamId: team.id,
    teamName: team.name,
    isUser: team.isUser,
    isAutopick,
    externalPlayerId: player.externalPlayerId,
    player,
  };

  const teams = state.teams.map((entry) =>
    entry.id === team.id
      ? {
          ...entry,
          roster: [
            ...entry.roster,
            {
              externalPlayerId: player.externalPlayerId,
              position: player.position,
              slotType,
              round: resolution.round,
              pickNumber: state.currentPick,
            },
          ],
        }
      : entry,
  );

  const nextPick = state.currentPick + 1;
  const completed = nextPick > totalPicks;
  const nextResolution = completed
    ? null
    : resolveDraftOrder(nextPick, state.config.teamCount, state.config.draftType);

  return {
    ...state,
    status: completed ? "COMPLETED" : "IN_PROGRESS",
    currentPick: completed ? state.currentPick : nextPick,
    currentRound: completed
      ? state.config.totalRounds
      : nextResolution!.round,
    teams,
    picks: [...state.picks, pick],
    draftedIds: [...state.draftedIds, player.externalPlayerId],
    queue: state.queue.filter((id) => id !== player.externalPlayerId),
  };
}

export function advanceBotPicks(
  initialState: MockDraftState,
  pool: MockDraftPlayer[],
): MockDraftState {
  let state = initialState;
  const rankedPool = rankMockDraftPool(pool);
  const rankedIds = rankedPool.map((p) => p.externalPlayerId);

  while (state.status === "IN_PROGRESS") {
    const onClock = getTeamOnClock(state);
    if (!onClock || onClock.isUser) break;

    const draftedSet = new Set(state.draftedIds);
    const available = rankedPool.filter((p) => !draftedSet.has(p.externalPlayerId));
    const chosen = chooseBotMockPick(
      available,
      onClock,
      state.config.settings,
      rankedIds,
    );
    if (!chosen) {
      state = { ...state, status: "COMPLETED" };
      break;
    }
    state = applyPickToState(state, chosen, true);
  }

  return state;
}

export function createMockDraft(
  config: MockDraftConfig,
  pool: MockDraftPlayer[],
): MockDraftState {
  const teamCount = Math.max(2, Math.min(16, Math.floor(config.teamCount)));
  const totalRounds = Math.max(
    1,
    Math.min(20, Math.floor(config.totalRounds), config.settings.rosterSize || 15),
  );
  const userSeat = Math.max(1, Math.min(teamCount, Math.floor(config.userSeat)));

  const normalizedConfig: MockDraftConfig = {
    ...config,
    teamCount,
    totalRounds,
    userSeat,
    settings: {
      ...config.settings,
      rosterSize: Math.max(config.settings.rosterSize, totalRounds),
    },
  };

  let botIndex = 1;
  const teams: MockDraftTeam[] = Array.from({ length: teamCount }, (_, index) => {
    const seat = index + 1;
    const isUser = seat === userSeat;
    return {
      id: isUser ? "mock-user" : `mock-bot-${seat}`,
      name: isUser
        ? config.userTeamName?.trim() || "Your Team"
        : `Ranked Bot ${botIndex++}`,
      seat,
      isUser,
      roster: [],
    };
  });

  const initial: MockDraftState = {
    config: normalizedConfig,
    status: "IN_PROGRESS",
    currentPick: 1,
    currentRound: 1,
    teams,
    picks: [],
    draftedIds: [],
    queue: [],
  };

  return advanceBotPicks(initial, pool);
}

export function makeMockDraftPick(
  state: MockDraftState,
  pool: MockDraftPlayer[],
  externalPlayerId: string,
  isAutopick = false,
): MockDraftState {
  if (state.status !== "IN_PROGRESS") {
    throw new Error("Mock draft is already completed");
  }
  const onClock = getTeamOnClock(state);
  if (!onClock?.isUser) {
    throw new Error("It is not your turn to pick");
  }
  if (state.draftedIds.includes(externalPlayerId)) {
    throw new Error("Player has already been drafted");
  }
  const player = pool.find((item) => item.externalPlayerId === externalPlayerId);
  if (!player) {
    throw new Error("Player not found in mock draft pool");
  }

  const afterUserPick = applyPickToState(state, player, isAutopick);
  return advanceBotPicks(afterUserPick, pool);
}

export function autopickUserMockTurn(
  state: MockDraftState,
  pool: MockDraftPlayer[],
): MockDraftState {
  if (state.status !== "IN_PROGRESS") return state;
  const onClock = getTeamOnClock(state);
  if (!onClock?.isUser) return advanceBotPicks(state, pool);

  const rankedPool = rankMockDraftPool(pool);
  const draftedSet = new Set(state.draftedIds);
  const available = rankedPool.filter((p) => !draftedSet.has(p.externalPlayerId));
  const rankedIds = available.map((p) => p.externalPlayerId);
  const chosen = chooseAutopick(
    available,
    onClock.roster,
    state.config.settings,
    state.queue,
    rankedIds,
  );
  if (!chosen) return { ...state, status: "COMPLETED" };
  return makeMockDraftPick(state, pool, chosen.externalPlayerId, true);
}

export function simRemainingMockDraft(
  initialState: MockDraftState,
  pool: MockDraftPlayer[],
): MockDraftState {
  let state = initialState;
  let guard = 0;
  const maxSteps = state.config.teamCount * state.config.totalRounds + 5;
  while (state.status === "IN_PROGRESS" && guard < maxSteps) {
    state = autopickUserMockTurn(state, pool);
    guard += 1;
  }
  return state;
}

export function buildMockDraftRecap(
  state: MockDraftState,
  pool: MockDraftPlayer[],
): MockDraftRecap {
  const byId = new Map(pool.map((player) => [player.externalPlayerId, player]));

  const summarizeTeam = (team: MockDraftTeam): MockDraftTeamRecap => {
    const positionCounts: Record<string, number> = Object.fromEntries(
      DRAFT_POSITION_ORDER.map((pos) => [pos, 0]),
    );
    let projectedSeasonTotal = 0;
    let projectedWeeklyAvg = 0;
    let startersCount = 0;
    let benchCount = 0;

    for (const entry of team.roster) {
      positionCounts[entry.position] = (positionCounts[entry.position] ?? 0) + 1;
      if (entry.slotType === "STARTER") startersCount += 1;
      else benchCount += 1;
      const player = byId.get(entry.externalPlayerId);
      if (player?.projectedTotalPoints != null) {
        projectedSeasonTotal += player.projectedTotalPoints;
      }
      if (player?.projectedAvgPoints != null) {
        projectedWeeklyAvg += player.projectedAvgPoints;
      }
    }

    return {
      teamId: team.id,
      teamName: team.name,
      seat: team.seat,
      isUser: team.isUser,
      picksCount: team.roster.length,
      startersCount,
      benchCount,
      projectedSeasonTotal: roundPoints(projectedSeasonTotal),
      projectedWeeklyAvg: roundPoints(projectedWeeklyAvg),
      positionCounts,
    };
  };

  const teamStandings = state.teams
    .map(summarizeTeam)
    .sort(
      (a, b) =>
        b.projectedSeasonTotal - a.projectedSeasonTotal || a.seat - b.seat,
    );

  const userTeam = teamStandings.find((team) => team.isUser)!;
  const userRankAmongTeams =
    teamStandings.findIndex((team) => team.isUser) + 1;
  const rawUserTeam = state.teams.find((team) => team.isUser)!;

  const hydrate = (entry: MockDraftRosterEntry) => ({
    ...entry,
    player: byId.get(entry.externalPlayerId)!,
  });

  const userStarters = rawUserTeam.roster
    .filter((entry) => entry.slotType === "STARTER" && byId.has(entry.externalPlayerId))
    .map(hydrate);
  const userBench = rawUserTeam.roster
    .filter((entry) => entry.slotType !== "STARTER" && byId.has(entry.externalPlayerId))
    .map(hydrate);

  return {
    totalPicks: state.picks.length,
    userTeam,
    userRankAmongTeams,
    userStarters,
    userBench,
    teamStandings,
  };
}
