import { GameStatus } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateSchedule, ScheduleError } from "@/lib/schedule/service";

const prisma = vi.hoisted(() => ({
  league: { findUnique: vi.fn() },
  matchup: { count: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
  game: { aggregate: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: prisma }));

const season = 2998;
const leagueId = "league";

function seedGames(firstScheduledWeek: number) {
  const games = Array.from({ length: 18 }, (_, index) => ({
    season,
    week: index + 1,
    status: index + 1 < firstScheduledWeek ? GameStatus.FINAL : GameStatus.SCHEDULED,
  }));

  prisma.game.aggregate.mockImplementation(
    async ({ where, _min }: { where: { season: number; status?: GameStatus }; _min?: { week: boolean } }) => {
      const weeks = games
        .filter((game) => game.season === where.season && (!where.status || game.status === where.status))
        .map((game) => game.week);
      return _min
        ? { _min: { week: weeks.length ? Math.min(...weeks) : null } }
        : { _max: { week: weeks.length ? Math.max(...weeks) : null } };
    },
  );
}

describe("generateSchedule", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    prisma.league.findUnique.mockResolvedValue({
      id: leagueId,
      season,
      settings: { regularSeasonWeeks: 14 },
      teams: [{ id: "home", divisionId: null }, { id: "away", divisionId: null }],
      drafts: [],
    });
    prisma.matchup.count.mockResolvedValue(0);
    prisma.$transaction.mockImplementation(async (callback) => callback(prisma));
  });

  it("generates only weeks 15–18 when weeks 1–14 are already final", async () => {
    seedGames(15);

    await expect(generateSchedule({ leagueId })).resolves.toEqual({
      season, startWeek: 15, weeks: 4, matchups: 4,
    });
    expect(prisma.matchup.createMany.mock.calls[0][0].data.map(
      (matchup: { week: number }) => matchup.week,
    )).toEqual([15, 16, 17, 18]);
  });

  it("rejects schedule generation when no NFL weeks remain scheduled", async () => {
    seedGames(19);

    const generation = generateSchedule({ leagueId });
    await expect(generation).rejects.toBeInstanceOf(ScheduleError);
    await expect(generation).rejects.toMatchObject({
      code: "SEASON_OVER",
      message: "No upcoming NFL weeks remain in this season",
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("generates weeks 1 through the league's regular-season limit before week 1", async () => {
    seedGames(1);

    await expect(generateSchedule({ leagueId })).resolves.toEqual({
      season, startWeek: 1, weeks: 14, matchups: 14,
    });
    expect(prisma.matchup.createMany.mock.calls[0][0].data.map(
      (matchup: { week: number }) => matchup.week,
    )).toEqual(Array.from({ length: 14 }, (_, index) => index + 1));
  });
});
