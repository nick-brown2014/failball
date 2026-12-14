import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ScoreSnapshot } from "@/lib/realtime/liveScoreState";
import { watchLiveScores } from "@/lib/realtime/watchLiveScores";
import { publishMatchupScores, subscribe } from "@/lib/realtime/events";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const getServerSession = vi.hoisted(() => vi.fn());
vi.mock("next-auth", () => ({ getServerSession }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

const exec = promisify(execFile);
const season = 2998;
const week = 1;

class TestEventSource extends EventTarget {
  static latest: TestEventSource;
  onopen?: () => void;
  closed = false;

  constructor() {
    super();
    TestEventSource.latest = this;
  }

  close() { this.closed = true; }
}

function request(path: "stream" | "snapshot", leagueId?: string, signal?: AbortSignal) {
  return new Request(`http://localhost/api/live/${path}${leagueId ? `?leagueId=${leagueId}` : ""}`, { signal });
}

describe.skipIf(!testDatabaseUrl)("live score delivery against PostgreSQL", () => {
  const userIds: string[] = [];
  const leagueIds: string[] = [];
  let db: PrismaClient;
  let stream: typeof import("@/app/api/live/stream/route").GET;
  let snapshot: typeof import("@/app/api/live/snapshot/route").GET;
  let memberId: string;
  let otherMemberId: string;
  let leagueId: string;
  let otherLeagueId: string;
  let matchup: { id: string; leagueId: string; homeTeamId: string; awayTeamId: string };
  let otherMatchup: typeof matchup;

  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", testDatabaseUrl);
    vi.stubEnv("REALTIME_WEBHOOK_URL", "");
    db = (await import("@/lib/prisma")).default;
    ({ GET: stream } = await import("@/app/api/live/stream/route"));
    ({ GET: snapshot } = await import("@/app/api/live/snapshot/route"));
    async function createLeague() {
      const user = await db.user.create({ data: { email: `${randomUUID()}@example.test` } });
      userIds.push(user.id);
      const league = await db.league.create({
        data: {
          name: "Live test",
          season,
          createdById: user.id,
          memberships: { create: { userId: user.id } },
        },
      });
      leagueIds.push(league.id);
      return { userId: user.id, leagueId: league.id };
    }
    ({ userId: memberId, leagueId } = await createLeague());
    ({ userId: otherMemberId, leagueId: otherLeagueId } = await createLeague());

    async function createMatchup(id: string) {
      const [home, away] = await Promise.all(userIds.map((userId) => db.team.create({
        data: { name: "Live test team", leagueId: id, userId },
      })));
      return db.matchup.create({
        data: {
          leagueId: id, homeTeamId: home.id, awayTeamId: away.id, season, week,
          homeScore: 2, awayScore: 3,
        },
      });
    }
    matchup = await createMatchup(leagueId);
    otherMatchup = await createMatchup(otherLeagueId);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    getServerSession.mockReset();
  });

  afterAll(async () => {
    try {
      if (!db) return;
      await db.league.deleteMany({ where: { id: { in: leagueIds } } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
      await db.$disconnect();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("rejects anonymous and cross-league access and isolates mixed updates and revoked members", async () => {
    expect((await stream(request("stream", leagueId))).status).toBe(401);
    expect((await snapshot(request("snapshot", leagueId))).status).toBe(401);
    getServerSession.mockResolvedValue({ user: { id: otherMemberId } });
    expect((await stream(request("stream"))).status).toBe(400);
    expect((await snapshot(request("snapshot"))).status).toBe(400);
    const denied = await stream(request("stream", leagueId));
    expect(denied.status).toBe(403);
    expect(await denied.text()).toBe("Forbidden");
    expect((await snapshot(request("snapshot", leagueId))).status).toBe(403);

    getServerSession.mockResolvedValue({ user: { id: memberId } });
    const memberSnapshot: ScoreSnapshot = await (await snapshot(request("snapshot", leagueId))).json();
    expect(memberSnapshot.scores.map((score) => score.matchupId)).toEqual([matchup.id]);

    const abort = new AbortController();
    const response = await stream(request("stream", leagueId, AbortSignal.any([abort.signal, AbortSignal.timeout(3_000)])));
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    const updates = [otherMatchup, matchup].map(({ id, ...row }) => ({
      matchupId: id, ...row, season, week, homeScore: 5, awayScore: 3,
    }));
    try {
      expect(decoder.decode((await reader.read()).value)).toBe(": connected\n\n");
      await publishMatchupScores(season, week, updates);
      const frame = decoder.decode((await reader.read()).value);
      expect(frame).toContain(matchup.id);
      expect(frame).not.toContain(otherMatchup.id);

      await db.leagueMembership.delete({ where: { userId_leagueId: { userId: memberId, leagueId } } });
      await publishMatchupScores(season, week, updates);
      expect((await reader.read()).done).toBe(true);
    } finally {
      abort.abort();
      await db.leagueMembership.upsert({
        where: { userId_leagueId: { userId: memberId, leagueId } },
        update: {},
        create: { userId: memberId, leagueId },
      });
    }
  });

  async function publishInSeparateProcess(homeScore: number) {
    await exec(process.execPath, ["--import", "tsx", "-e", `
      const { prisma } = require("./src/lib/prisma.ts");
      const { publishMatchupScores } = require("./src/lib/realtime/events.ts");
      (async () => {
        try {
          const [id, score] = process.argv.slice(1);
          const { leagueId, season, week, homeTeamId, awayTeamId, awayScore } =
            await prisma.matchup.update({ where: { id }, data: { homeScore: Number(score) } });
          await publishMatchupScores(season, week, [{
            matchupId: id, leagueId, season, week, homeTeamId, awayTeamId,
            homeScore: Number(score), awayScore: Number(awayScore),
          }]);
        } finally {
          await prisma.$disconnect();
        }
      })().catch((error) => { console.error(error); process.exitCode = 1; });
    `, matchup.id, String(homeScore)], {
      env: { ...process.env, DATABASE_URL: testDatabaseUrl, DIRECT_URL: testDatabaseUrl },
    });
  }

  it("recovers scores published by a different process via polling and immediately on reconnect", async () => {
    getServerSession.mockResolvedValue({ user: { id: memberId } });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
    vi.stubGlobal("EventSource", TestEventSource);
    vi.stubGlobal("fetch", vi.fn((url: string) => snapshot(new Request(`http://localhost${url}`))));
    const onUpdate = vi.fn();
    const localBus = vi.fn();
    const unsubscribe = subscribe(localBus);
    const stop = watchLiveScores(leagueId, matchup.id, onUpdate);
    async function expectScore(homeScore: number, corrected: boolean) {
      await vi.waitFor(() => {
        const score = onUpdate.mock.lastCall?.[0]?.scores[0];
        expect(score).toMatchObject({ matchupId: matchup.id, homeScore, awayScore: 3 });
        expect(Boolean(score?.scoreCorrectedAt)).toBe(corrected);
      });
    }

    try {
      await expectScore(2, false);
      await publishInSeparateProcess(9);
      expect(localBus).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(15_000);
      await expectScore(9, false);

      await db.matchup.update({ where: { id: matchup.id }, data: { isComplete: true } });
      await publishInSeparateProcess(9);
      const finalized = await db.matchup.findUniqueOrThrow({ where: { id: matchup.id } });
      expect(finalized.scoreCorrectedAt).toBeNull();
      await publishInSeparateProcess(11);
      expect(localBus).not.toHaveBeenCalled();
      TestEventSource.latest.onopen?.();
      await vi.advanceTimersByTimeAsync(1_000);
      await expectScore(11, true);
      expect(onUpdate.mock.lastCall?.[0].scores[0].isComplete).toBe(true);
    } finally {
      stop();
      unsubscribe();
    }
  }, 12_000);
});
