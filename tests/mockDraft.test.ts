import { describe, expect, it } from "vitest";
import {
  autopickUserMockTurn,
  buildMockDraftRecap,
  createMockDraft,
  makeMockDraftPick,
  simRemainingMockDraft,
  type MockDraftPlayer,
} from "@/lib/draft/mock";

const SAMPLE_POOL: MockDraftPlayer[] = [
  { externalPlayerId: "qb1", fullName: "QB One", position: "QB", nflTeam: "KC", injuryStatus: null, rank: 1, projectedTotalPoints: 180, projectedAvgPoints: 10.6, lastSeasonTotalPoints: 170 },
  { externalPlayerId: "rb1", fullName: "RB One", position: "RB", nflTeam: "BUF", injuryStatus: null, rank: 2, projectedTotalPoints: 165, projectedAvgPoints: 9.7, lastSeasonTotalPoints: 155 },
  { externalPlayerId: "wr1", fullName: "WR One", position: "WR", nflTeam: "DET", injuryStatus: "Questionable", rank: 3, projectedTotalPoints: 150, projectedAvgPoints: 8.8, lastSeasonTotalPoints: 145 },
  { externalPlayerId: "te1", fullName: "TE One", position: "TE", nflTeam: "SF", injuryStatus: null, rank: 4, projectedTotalPoints: 130, projectedAvgPoints: 7.6, lastSeasonTotalPoints: 120 },
  { externalPlayerId: "rb2", fullName: "RB Two", position: "RB", nflTeam: "PHI", injuryStatus: null, rank: 5, projectedTotalPoints: 125, projectedAvgPoints: 7.4, lastSeasonTotalPoints: 118 },
  { externalPlayerId: "wr2", fullName: "WR Two", position: "WR", nflTeam: "BAL", injuryStatus: null, rank: 6, projectedTotalPoints: 120, projectedAvgPoints: 7.1, lastSeasonTotalPoints: 115 },
  { externalPlayerId: "qb2", fullName: "QB Two", position: "QB", nflTeam: "CIN", injuryStatus: null, rank: 7, projectedTotalPoints: 115, projectedAvgPoints: 6.8, lastSeasonTotalPoints: 110 },
  { externalPlayerId: "rb3", fullName: "RB Three", position: "RB", nflTeam: "DAL", injuryStatus: null, rank: 8, projectedTotalPoints: 110, projectedAvgPoints: 6.5, lastSeasonTotalPoints: 105 },
  { externalPlayerId: "wr3", fullName: "WR Three", position: "WR", nflTeam: "MIA", injuryStatus: null, rank: 9, projectedTotalPoints: 105, projectedAvgPoints: 6.2, lastSeasonTotalPoints: 100 },
  { externalPlayerId: "te2", fullName: "TE Two", position: "TE", nflTeam: "GB", injuryStatus: null, rank: 10, projectedTotalPoints: 100, projectedAvgPoints: 5.9, lastSeasonTotalPoints: 95 },
  { externalPlayerId: "def1", fullName: "DEF One", position: "DEF", nflTeam: "NYJ", injuryStatus: null, rank: 11, projectedTotalPoints: 95, projectedAvgPoints: 5.6, lastSeasonTotalPoints: 90 },
  { externalPlayerId: "st1", fullName: "ST One", position: "ST", nflTeam: "CLE", injuryStatus: null, rank: 12, projectedTotalPoints: 90, projectedAvgPoints: 5.3, lastSeasonTotalPoints: 85 },
  { externalPlayerId: "rb4", fullName: "RB Four", position: "RB", nflTeam: "HOU", injuryStatus: null, rank: 13, projectedTotalPoints: 85, projectedAvgPoints: 5.0, lastSeasonTotalPoints: 80 },
  { externalPlayerId: "wr4", fullName: "WR Four", position: "WR", nflTeam: "LAR", injuryStatus: null, rank: 14, projectedTotalPoints: 80, projectedAvgPoints: 4.7, lastSeasonTotalPoints: 75 },
  { externalPlayerId: "qb3", fullName: "QB Three", position: "QB", nflTeam: "SEA", injuryStatus: null, rank: 15, projectedTotalPoints: 75, projectedAvgPoints: 4.4, lastSeasonTotalPoints: 70 },
  { externalPlayerId: "wr5", fullName: "WR Five", position: "WR", nflTeam: "MIN", injuryStatus: null, rank: 16, projectedTotalPoints: 70, projectedAvgPoints: 4.1, lastSeasonTotalPoints: 65 },
];

const DEFAULT_SETTINGS = {
  rosterSize: 15,
  qbSlots: 1,
  rbSlots: 2,
  wrSlots: 2,
  teSlots: 1,
  flexSlots: 1,
  stSlots: 1,
  defSlots: 1,
  benchSize: 5,
  irSlots: 1,
};

describe("solo mock draft engine", () => {
  it("auto-advances ranked bots before the user's seat in snake order", () => {
    const state = createMockDraft(
      {
        teamCount: 4,
        totalRounds: 4,
        userSeat: 3,
        draftType: "SNAKE",
        settings: DEFAULT_SETTINGS,
      },
      SAMPLE_POOL,
    );

    expect(state.status).toBe("IN_PROGRESS");
    expect(state.picks).toHaveLength(2);
    expect(state.picks[0].teamId).toBe("mock-bot-1");
    expect(state.picks[1].teamId).toBe("mock-bot-2");
    expect(state.picks.every((pick) => pick.isAutopick)).toBe(true);
    expect(state.currentPick).toBe(3);
  });

  it("applies user pick, advances bots around the snake turn, and rejects duplicate picks", () => {
    let state = createMockDraft(
      {
        teamCount: 4,
        totalRounds: 3,
        userSeat: 2,
        draftType: "SNAKE",
        settings: DEFAULT_SETTINGS,
      },
      SAMPLE_POOL,
    );

    expect(state.currentPick).toBe(2);
    const alreadyDrafted = state.draftedIds[0];
    expect(() => makeMockDraftPick(state, SAMPLE_POOL, alreadyDrafted)).toThrow(
      "Player has already been drafted",
    );

    const available = SAMPLE_POOL.find((p) => !state.draftedIds.includes(p.externalPlayerId))!;
    state = makeMockDraftPick(state, SAMPLE_POOL, available.externalPlayerId);

    const userPick = state.picks.find((p) => p.teamId === "mock-user");
    expect(userPick?.externalPlayerId).toBe(available.externalPlayerId);
    expect(userPick?.isAutopick).toBe(false);
    // In a 4-team snake, seat 2 picks at #2, #7, #10
    expect(state.currentPick).toBe(7);
  });

  it("respects the user's queue when autopicking a user turn", () => {
    let state = createMockDraft(
      {
        teamCount: 4,
        totalRounds: 2,
        userSeat: 1,
        draftType: "LINEAR",
        settings: DEFAULT_SETTINGS,
      },
      SAMPLE_POOL,
    );

    state = { ...state, queue: ["wr2", "te1"] };
    state = autopickUserMockTurn(state, SAMPLE_POOL);

    expect(state.picks[0].teamId).toBe("mock-user");
    expect(state.picks[0].externalPlayerId).toBe("wr2");
    expect(state.queue).toEqual(["te1"]);
  });

  it("simulates remaining picks to completion with unique players and builds a complete recap", () => {
    const initial = createMockDraft(
      {
        teamCount: 4,
        totalRounds: 4,
        userSeat: 4,
        draftType: "SNAKE",
        settings: DEFAULT_SETTINGS,
      },
      SAMPLE_POOL,
    );

    const completed = simRemainingMockDraft(initial, SAMPLE_POOL);
    expect(completed.status).toBe("COMPLETED");
    expect(completed.picks).toHaveLength(16);
    expect(new Set(completed.draftedIds).size).toBe(16);

    const recap = buildMockDraftRecap(completed, SAMPLE_POOL);
    expect(recap.teamStandings).toHaveLength(4);
    expect(recap.userTeam.picksCount).toBe(4);
    expect(recap.userRankAmongTeams).toBeGreaterThanOrEqual(1);
    expect(recap.userRankAmongTeams).toBeLessThanOrEqual(4);
    expect(recap.userTeam.projectedSeasonTotal).toBeGreaterThan(0);
    expect(recap.userTeam.startersCount + recap.userTeam.benchCount).toBe(4);
  });
});
