import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { GET } from "@/app/api/sync/discovery-lab/route";
import { discoveryFeeds, fetchDiscoveryFeed, parseDiscoveryScope } from "@/lib/nfl/providers/discoveryLab";
import { matchDiscoveryPlayers, syncDiscoveryLab } from "@/lib/nfl/syncDiscoveryLab";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Discovery Lab", () => {
  it("validates scope and builds vendor paths", () => {
    expect(discoveryFeeds(parseDiscoveryScope("week", "2025", "1"))).toContainEqual({
      feed: "PlayerGameStatsByWeek", scope: "2025REG/1", path: "PlayerGameStatsByWeek/2025REG/1",
    });
    expect(discoveryFeeds(parseDiscoveryScope("date", null, null, "2025-09-07"))[0].path)
      .toBe("DfsSlatesByDate/2025-SEP-07");
    expect(() => parseDiscoveryScope("date", null, null, "2025-02-30")).toThrow();
    expect(() => parseDiscoveryScope("week", "2025REG", "0")).toThrow();
  });

  it("uses header authentication and rejects malformed feeds without leaking the key", async () => {
    vi.stubEnv("SDIO_API_KEY", "test-key");
    vi.stubEnv("SDIO_BASE_URL", "https://example.test/fantasy/json/");
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ message: "test-key" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json([null]))
      .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal("fetch", fetch);
    await expect(fetchDiscoveryFeed("Teams")).rejects.toThrow("Discovery Lab Teams returned HTTP 401");
    await expect(fetchDiscoveryFeed("Teams")).rejects.toThrow("invalid response");
    await expect(fetchDiscoveryFeed("FantasyPlayersIDP")).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledWith("https://example.test/fantasy/json/Teams", expect.objectContaining({
      headers: { "Ocp-Apim-Subscription-Key": "test-key" },
      redirect: "error",
    }));
  });

  it("does not overwrite known identities or link ambiguous IDs", () => {
    const player = (id: string, linked: string | null = null) => ({
      externalPlayerId: id, sleeperId: id, sportsDataId: linked,
    });
    expect(matchDiscoveryPlayers(
      [player("a"), player("b"), player("c"), player("owner", "3"), player("d"), player("e")],
      [1, 2, 3, 5, 6].map((PlayerID) => ({ PlayerID })),
      [
        { sleeperId: "a", sportsDataId: "1" },
        { sleeperId: "b", sportsDataId: "2" },
        { sleeperId: "candidate", sportsDataId: "2" },
        { sleeperId: "c", sportsDataId: "3" },
        { sleeperId: "d", sportsDataId: "4" },
        { sleeperId: "e", sportsDataId: "5" },
        { sleeperId: "e", sportsDataId: "6" },
      ],
    )).toEqual([{ externalPlayerId: "a", sportsDataId: "1" }]);
  });

  it("persists successful feeds, records partial failure, and writes source-isolated regular-season projections", async () => {
    vi.stubEnv("SDIO_API_KEY", "test-key");
    vi.stubEnv("SDIO_BASE_URL", "");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("DfsSlatesByWeek")) return new Response(null, { status: 503 });
      if (url.includes("PlayerGameProjectionStatsByWeek")) return Response.json([
        { PlayerID: 1, Position: "QB", Team: "BUF", PassingAttempts: 30 },
        { PlayerID: 99, Position: "QB", PassingAttempts: 25 },
      ]);
      if (url.includes("FantasyDefenseProjectionsByGame")) {
        return Response.json([{ Team: "BUF", Sacks: 3, PointsAllowed: 15 }]);
      }
      return Response.json([{ PlayerID: 1 }]);
    }));
    const upsert = vi.fn();
    const health = vi.fn();
    const deleteMany = vi.fn();
    const createMany = vi.fn().mockResolvedValue({ count: 2 });
    const client = {
      discoveryLabFeed: { upsert },
      syncHealth: { upsert: health },
      player: { findMany: vi.fn().mockResolvedValue([{ sportsDataId: "1", externalPlayerId: "4984" }]) },
      playerProjection: { deleteMany, createMany },
      $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
    } as unknown as PrismaClient;

    const result = await syncDiscoveryLab(parseDiscoveryScope("week", "2025", "1"), client);
    expect(result).toMatchObject({
      projections: 2, feeds: { PlayerGameStatsByWeek: 1 }, errors: { DfsSlatesByWeek: expect.stringContaining("503") },
    });
    expect(upsert).toHaveBeenCalledTimes(4);
    expect(health).toHaveBeenCalledWith(expect.objectContaining({
      where: { key: "discovery-lab:week:2025REG/1" },
      update: expect.objectContaining({ failed: true }),
    }));
    expect(deleteMany).toHaveBeenCalledWith({
      where: { source: "sportsdataio-discovery-lab", season: 2025, week: 1 },
    });
    expect(createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ externalPlayerId: "4984", stats: { pass_att: 30 } }),
        expect.objectContaining({ externalPlayerId: "BUF", position: "DEF", stats: { sack: 3, pts_allow: 15 } }),
      ],
      skipDuplicates: true,
    });
    await syncDiscoveryLab(parseDiscoveryScope("week", "2025POST", "1"), client);
    expect(createMany).toHaveBeenCalledTimes(1);
  });

  it("requires cron authorization and explicit configuration", async () => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    vi.stubEnv("SDIO_API_KEY", "");
    const request = (authorized: boolean) => new NextRequest("http://localhost/api/sync/discovery-lab?scope=global", {
      headers: authorized ? { authorization: "Bearer cron-secret" } : {},
    });
    expect((await GET(request(false))).status).toBe(401);
    expect((await GET(request(true))).status).toBe(503);
    vi.stubEnv("SDIO_API_KEY", "test-key");
    expect((await GET(new NextRequest("http://localhost/api/sync/discovery-lab", {
      headers: { "x-cron-secret": "cron-secret" },
    }))).status).toBe(400);
  });
});
