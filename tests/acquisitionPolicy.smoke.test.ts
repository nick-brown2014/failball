import {
  AcquisitionType, GameStatus, MemberRole, Position, PrismaClient, TransactionType,
  WaiverStatus, WaiverType,
} from "@prisma/client";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { nextWaiverClear } from "@/lib/waivers/policy";

const mocks = vi.hoisted(() => ({
  email: `acquisition-${Date.now()}@example.com`,
  players: new Map(["drop", "locked", "free", "replacement"].map((id) => [id, {
    externalPlayerId: id, position: "WR", fullName: id, nflTeam: id === "locked" ? "KC" : null,
    injuryStatus: null,
  }])),
}));
vi.mock("next-auth", () => ({
  getServerSession: async () => ({ user: { email: mocks.email } }),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/email/notifications", () => ({ notifyWaiverResults: vi.fn() }));
vi.mock("@/lib/players", () => ({
  getPlayer: async (id: string) => mocks.players.get(id) ?? null,
  getPlayerMap: async () => mocks.players,
  toRosterablePosition: (position: Position) => position,
}));

const url = process.env.TEST_DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const season = 2995;
const leagueIds: string[] = [];
const userIds: string[] = [];

describe.skipIf(!local)("player acquisition against Postgres", () => {
  let db: PrismaClient;
  let transact: typeof import("@/app/api/leagues/[id]/teams/[teamId]/transactions/route").POST;
  let submit: typeof import("@/app/api/leagues/[id]/waivers/route").POST;
  let processWaivers: typeof import("@/lib/waivers/process").processWaivers;
  const start = new Date("2026-09-06T20:00:00Z");

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.DIRECT_URL = url;
    db = (await import("@/lib/prisma")).default;
    transact = (await import("@/app/api/leagues/[id]/teams/[teamId]/transactions/route")).POST;
    submit = (await import("@/app/api/leagues/[id]/waivers/route")).POST;
    processWaivers = (await import("@/lib/waivers/process")).processWaivers;
    const [commissioner, opponent] = await Promise.all([
      db.user.create({ data: { email: mocks.email, name: "Commissioner" } }),
      db.user.create({ data: { email: `opponent-${mocks.email}`, name: "Opponent" } }),
    ]);
    userIds.push(commissioner.id, opponent.id);
    await db.game.create({ data: {
      externalGameId: mocks.email, season, week: 1, homeTeam: "KC", awayTeam: "BUF",
      kickoff: new Date("2026-09-06T19:00:00Z"), status: GameStatus.IN_PROGRESS,
    } });
  });

  afterAll(async () => {
    vi.useRealTimers();
    if (!db) return;
    await db.league.deleteMany({ where: { id: { in: leagueIds } } });
    await db.game.deleteMany({ where: { externalGameId: mocks.email } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.$disconnect();
  });

  it.each([WaiverType.ROLLING, WaiverType.RESET_WEEKLY, WaiverType.FAAB])(
    "%s serializes adds, competing bids, and repeated processing at the deadline",
    async (waiverType) => {
      vi.setSystemTime(start);
      try {
        const league = await db.league.create({ data: {
          name: waiverType, season, createdById: userIds[0],
          settings: { create: { waiverType, waiverProcessDay: 3 } },
          memberships: { create: { userId: userIds[0], role: MemberRole.COMMISSIONER } },
        } });
        const id = league.id;
        leagueIds.push(id);
        const [a, b] = await Promise.all(userIds.map((userId, index) => db.team.create({
          data: {
            leagueId: id, userId, name: `Team ${index}`, waiverPriority: index + 1,
            faabBudget: 100,
          },
        })));
        await db.rosterSlot.create({ data: {
          teamId: a.id, externalPlayerId: "drop", position: Position.WR, acquiredVia: AcquisitionType.DRAFT,
        } });
        function request(body: object) {
          return new NextRequest("http://localhost", { method: "POST", body: JSON.stringify(body) });
        }
        const roster = (teamId: string, body: object) =>
          transact(request(body), { params: Promise.resolve({ id, teamId }) });
        const bid = (teamId: string, externalPlayerId: string, faabBid: number) =>
          submit(request({ teamId, externalPlayerId, faabBid }), { params: Promise.resolve({ id }) });

        const freeAdds = await Promise.all([roster(a.id, { addPlayerId: "free" }), roster(b.id, { addPlayerId: "free" })]);
        expect(freeAdds.map((r) => r.status).sort()).toEqual([200, 409]);
        expect((await roster(a.id, { dropPlayerId: "drop" })).status).toBe(200);

        const [blockedDrop, lowBid, highBid] = await Promise.all([
          roster(a.id, { addPlayerId: "drop" }), bid(a.id, "drop", 10), bid(b.id, "drop", 20),
        ]);
        expect(blockedDrop.status).toBe(409);
        expect(await blockedDrop.json()).toMatchObject({ code: "PLAYER_ON_WAIVERS" });
        expect([lowBid.status, highBid.status]).toEqual([201, 201]);
        const locked = await roster(b.id, { addPlayerId: "locked" });
        expect(locked.status).toBe(409);
        expect(await locked.json()).toMatchObject({ code: "PLAYER_ON_WAIVERS" });
        expect((await bid(a.id, "locked", 0)).status).toBe(201);
        expect((await bid(a.id, "replacement", 0)).status).toBe(409);
        expect((await bid(a.id, "locked", 0)).status).toBe(409);

        const args = { leagueId: id, season, week: 2 };
        expect((await processWaivers(db, args)).processed).toBe(0);
        const clear = nextWaiverClear(start, 3);
        vi.setSystemTime(clear);
        const waiting = await roster(b.id, { addPlayerId: "drop" });
        expect(waiting.status).toBe(409);
        expect(await waiting.json()).toMatchObject({ code: "PLAYER_ON_WAIVERS" });
        const [instant, first, second] = await Promise.all([
          roster(b.id, { addPlayerId: "drop" }), processWaivers(db, args), processWaivers(db, args),
        ]);
        expect(instant.status).toBe(409);
        expect([first.processed, second.processed].sort()).toEqual([0, 3]);

        const claims = await db.waiverClaim.findMany({ where: { leagueId: id, externalPlayerId: "drop" } });
        const winner = waiverType === WaiverType.FAAB ? b.id : a.id;
        expect(claims.find((claim) => claim.status === WaiverStatus.APPROVED)?.teamId).toBe(winner);
        expect(claims.find((claim) => claim.status === WaiverStatus.FAILED)?.failureReason)
          .toBe("Player was claimed by another team");
        expect(await db.rosterSlot.findMany({ where: { team: { leagueId: id }, externalPlayerId: "drop" } }))
          .toMatchObject([{ teamId: winner, acquiredVia: AcquisitionType.WAIVER }]);
        expect(await db.transaction.count({ where: { leagueId: id, type: TransactionType.WAIVER } })).toBe(2);
        expect(Number((await db.team.findUniqueOrThrow({ where: { id: b.id } })).faabBudget))
          .toBe(waiverType === WaiverType.FAAB ? 80 : 100);
      } finally {
        vi.useRealTimers();
      }
    },
  );
});
