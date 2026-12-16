import { describe, expect, it } from "vitest";
import {
  buildWeeklyPlayerCue,
  getWeeklyPlayerContexts,
  projectionFreshness,
} from "@/lib/projections/weekly";
import type { LockGame } from "@/lib/lineup/locking";

describe("weekly projections and cues", () => {
  it("classifies projection freshness as fresh, stale, or missing", () => {
    const now = new Date("2026-10-10T18:00:00.000Z");
    expect(projectionFreshness(null, now)).toBe("missing");
    expect(projectionFreshness("not-a-date", now)).toBe("missing");
    expect(projectionFreshness("2026-10-10T12:00:00.000Z", now)).toBe("fresh");
    expect(projectionFreshness("2026-10-01T12:00:00.000Z", now)).toBe("stale");
  });

  it("builds kickoff, bye, lock, and injury cues from schedule games", () => {
    const now = new Date("2026-10-10T18:00:00.000Z");
    const games: LockGame[] = [
      {
        homeTeam: "KC",
        awayTeam: "BUF",
        kickoff: new Date("2026-10-11T17:00:00.000Z"),
        status: "SCHEDULED",
      },
      {
        homeTeam: "DET",
        awayTeam: "GB",
        kickoff: new Date("2026-10-10T17:00:00.000Z"),
        status: "IN_PROGRESS",
      },
    ];

    const scheduled = buildWeeklyPlayerCue(
      "p1",
      { nflTeam: "KC", injuryStatus: "Questionable" },
      games,
      now,
    );
    expect(scheduled.isBye).toBe(false);
    expect(scheduled.opponent).toBe("vs BUF");
    expect(scheduled.locked).toBe(false);
    expect(scheduled.injuryStatus).toBe("Questionable");
    expect(scheduled.kickoff).toBe("2026-10-11T17:00:00.000Z");

    const away = buildWeeklyPlayerCue(
      "p2",
      { nflTeam: "BUF", injuryStatus: null },
      games,
      now,
    );
    expect(away.opponent).toBe("@ KC");

    const live = buildWeeklyPlayerCue(
      "p3",
      { nflTeam: "DET", injuryStatus: "Out" },
      games,
      now,
    );
    expect(live.locked).toBe(true);
    expect(live.gameStatus).toBe("IN_PROGRESS");

    const bye = buildWeeklyPlayerCue(
      "p4",
      { nflTeam: "MIA", injuryStatus: null },
      games,
      now,
    );
    expect(bye.isBye).toBe(true);
    expect(bye.gameStatus).toBe("BYE");
    expect(bye.kickoff).toBeNull();

    const noSchedule = buildWeeklyPlayerCue(
      "p5",
      { nflTeam: "MIA", injuryStatus: null },
      [],
      now,
    );
    expect(noSchedule.isBye).toBe(false);
    expect(noSchedule.gameStatus).toBe("NO_SCHEDULE");
  });

  it("translates Failball projections with freshness and breakdown and zeroes BYE weeks", async () => {
    const now = new Date("2026-10-10T18:00:00.000Z");
    const games: LockGame[] = [
      {
        homeTeam: "KC",
        awayTeam: "BUF",
        kickoff: new Date("2026-10-11T17:00:00.000Z"),
        status: "SCHEDULED",
      },
    ];

    const fakePrisma = {
      leagueSettings: {
        findUnique: async () => ({
          qbInterception: 4,
          qbSack: 1.5,
          qbFumble: 3,
          qbIncomplete: 0.25,
        }),
      },
      playerProjection: {
        findMany: async () => [
          {
            externalPlayerId: "qb1",
            week: 5,
            position: "QB",
            stats: {
              pass_att: 34,
              pass_cmp: 19,
              pass_yd: 210,
              pass_td: 1,
              pass_int: 2,
              pass_sack: 3,
              fum_lost: 1,
            },
            fetchedAt: new Date("2026-10-10T15:00:00.000Z"),
            updatedAt: new Date("2026-10-10T15:00:00.000Z"),
            sourceUpdatedAt: new Date("2026-10-10T15:00:00.000Z"),
          },
          {
            externalPlayerId: "qb2",
            week: 5,
            position: "QB",
            stats: {
              pass_att: 30,
              pass_cmp: 18,
              pass_int: 1,
              pass_sack: 2,
            },
            fetchedAt: new Date("2026-10-10T15:00:00.000Z"),
            updatedAt: new Date("2026-10-10T15:00:00.000Z"),
            sourceUpdatedAt: new Date("2026-10-10T15:00:00.000Z"),
          },
        ],
      },
      playerWeekStats: {
        findMany: async () => [],
        groupBy: async () => [],
      },
      player: {
        findMany: async () => [],
      },
      game: {
        findMany: async () => games,
      },
      $queryRaw: async () => [],
    };

    const contexts = await getWeeklyPlayerContexts({
      leagueId: "league-1",
      season: 2026,
      week: 5,
      externalPlayerIds: ["qb1", "qb2"],
      playerMap: new Map([
        ["qb1", { nflTeam: "KC", injuryStatus: "Questionable", position: "QB" }],
        ["qb2", { nflTeam: "MIA", injuryStatus: null, position: "QB" }],
      ]),
      games,
      now,
      prismaClient: fakePrisma as unknown as Parameters<typeof getWeeklyPlayerContexts>[0]["prismaClient"],
    });

    const playing = contexts.get("qb1")!;
    expect(playing.cue.isBye).toBe(false);
    expect(playing.cue.opponent).toBe("vs BUF");
    expect(playing.projection.freshness).toBe("fresh");
    expect(playing.projection.points).not.toBeNull();
    expect(playing.projection.points!).toBeGreaterThan(0);
    expect(playing.projection.breakdown.length).toBeGreaterThan(0);

    const onBye = contexts.get("qb2")!;
    expect(onBye.cue.isBye).toBe(true);
    expect(onBye.projection.grain).toBe("BYE");
    expect(onBye.projection.points).toBe(0);
  });
});
