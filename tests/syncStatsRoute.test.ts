import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/sync/stats/route";

const mocks = vi.hoisted(() => ({
  prisma: {
    matchup: { findMany: vi.fn() },
    game: { findMany: vi.fn(), update: vi.fn(), upsert: vi.fn() },
    player: { findMany: vi.fn() },
  },
  getPlays: vi.fn(),
  deriveAndPersist: vi.fn(),
  upsertPlays: vi.fn(),
  recomputeWeekScores: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/nfl", () => ({
  getBackfillPbpProvider: () => ({ name: "nflverse", getPlays: mocks.getPlays }),
}));
vi.mock("@/lib/nfl/ingest", () => ({
  deriveAndPersist: mocks.deriveAndPersist,
  upsertPlays: mocks.upsertPlays,
}));
vi.mock("@/lib/scoring/updateMatchups", () => ({
  recomputeWeekScores: mocks.recomputeWeekScores,
}));

const week = { season: 2026, week: 16 };

function request(params = "", method = "GET", authorized = true) {
  return new NextRequest(`http://localhost/api/sync/stats${params}`, {
    method,
    headers: authorized ? { authorization: "Bearer test-cron" } : undefined,
  });
}

describe("/api/sync/stats", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("CRON_SECRET", "test-cron");
    mocks.prisma.player.findMany.mockResolvedValue([]);
    mocks.deriveAndPersist.mockResolvedValue([]);
    mocks.recomputeWeekScores.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("refuses unauthorized and partially specified requests before fetching", async () => {
    expect((await GET(request("", "GET", false))).status).toBe(401);
    expect((await GET(request("?season=2026"))).status).toBe(400);
    expect(mocks.prisma.matchup.findMany).not.toHaveBeenCalled();
    expect(mocks.getPlays).not.toHaveBeenCalled();
  });

  it("skips when there are no incomplete matchups", async () => {
    mocks.prisma.matchup.findMany.mockResolvedValue([]);

    const response = await GET(request());

    expect(await response.json()).toEqual({ ok: true, mode: "scheduled", skipped: true, weeks: [] });
    expect(mocks.prisma.game.findMany).not.toHaveBeenCalled();
    expect(mocks.getPlays).not.toHaveBeenCalled();
  });

  it("skips when none of the incomplete weeks have started", async () => {
    mocks.prisma.matchup.findMany.mockResolvedValue([week]);
    mocks.prisma.game.findMany.mockResolvedValue([]);

    const response = await GET(request());

    expect(await response.json()).toEqual({ ok: true, mode: "scheduled", skipped: true, weeks: [] });
    expect(mocks.prisma.game.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [
        { OR: [week] },
        { OR: [
          { kickoff: { lte: expect.any(Date) } },
          { status: { in: ["IN_PROGRESS", "FINAL"] } },
        ] },
      ] },
    }));
    expect(mocks.getPlays).not.toHaveBeenCalled();
  });

  it("handles a week with no published plays and continues importing other started weeks", async () => {
    const nextWeek = { ...week, week: 17 };
    const play = {
      externalGameId: "2026_17_WAS_LV", externalPlayId: "play-1",
      offenseTeam: "WAS", defenseTeam: "LV",
    };
    mocks.prisma.matchup.findMany.mockResolvedValue([week, nextWeek]);
    mocks.prisma.game.findMany.mockResolvedValueOnce([week, nextWeek]).mockResolvedValueOnce([]);
    mocks.getPlays.mockResolvedValueOnce([]).mockResolvedValueOnce([play]);
    mocks.prisma.game.upsert.mockResolvedValue({ id: "nflverse-game" });

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true, mode: "scheduled", skipped: false,
      weeks: [{ ...week, plays: 0 }, { ...nextWeek, plays: 1 }],
    });
    expect(mocks.getPlays.mock.calls).toEqual([[2026, 16], [2026, 17]]);
    expect(mocks.prisma.game.upsert).toHaveBeenCalledOnce();
    expect(mocks.deriveAndPersist).toHaveBeenCalledOnce();
  });

  it("matches the nflverse team pair to an existing SportsDataIO game and scores only imported plays", async () => {
    const play = {
      ...week, externalGameId: "2026_16_JAX_LA", externalPlayId: "play-1",
      offenseTeam: null, defenseTeam: null, raw: { home_team: "LA", away_team: "JAX" },
    };
    mocks.getPlays.mockResolvedValue([play]);
    mocks.prisma.game.findMany.mockResolvedValue([
      { id: "sportsdataio-game", homeTeam: "LAR", awayTeam: "JAC" },
    ]);
    mocks.prisma.game.update.mockResolvedValue({ id: "sportsdataio-game" });

    const response = await POST(request("?season=2026&week=16", "POST"));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ mode: "backfill", games: 1, plays: 1 });
    expect(mocks.prisma.game.update).toHaveBeenCalledWith({
      where: { id: "sportsdataio-game" }, data: { status: "FINAL" },
    });
    expect(mocks.prisma.game.upsert).not.toHaveBeenCalled();
    expect(mocks.upsertPlays).toHaveBeenCalledWith("sportsdataio-game", [play], "nflverse");
    expect(mocks.deriveAndPersist).toHaveBeenCalledWith({
      ...week, plays: [play], source: "nflverse", isFinal: false,
    });
  });
});
