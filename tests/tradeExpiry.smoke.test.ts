import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/sync/trades/route";
import prisma from "@/lib/prisma";
import { effectiveTradeStatus } from "@/lib/trades/expiry";

const dbUrl = process.env.TEST_DATABASE_URL;

it("shows a pending trade as expired at the cutoff but preserves terminal states", () => {
  const now = new Date();
  expect(effectiveTradeStatus({ status: "PENDING", expiresAt: now }, now)).toBe("EXPIRED");
  expect(effectiveTradeStatus({ status: "WITHDRAWN", expiresAt: now }, now)).toBe("WITHDRAWN");
});

describe.skipIf(!dbUrl)("trade expiry with Postgres", () => {
  afterAll(async () => {
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  });

  it("automatically expires only overdue pending trades and is safe to repeat", async () => {
    vi.stubEnv("DATABASE_URL", dbUrl!);
    vi.stubEnv("CRON_SECRET", "local-trade-test");
    const user = await prisma.user.create({ data: { email: `${crypto.randomUUID()}@example.test` } });
    const receiver = await prisma.user.create({ data: { email: `${crypto.randomUUID()}@example.test` } });
    const league = await prisma.league.create({ data: { name: "Expiry test", season: 2990, createdById: user.id } });
    try {
      const proposer = await prisma.team.create({ data: { name: "Proposer", userId: user.id, leagueId: league.id } });
      const recipient = await prisma.team.create({ data: { name: "Receiver", userId: receiver.id, leagueId: league.id } });
      const scope = { leagueId: league.id, proposingTeamId: proposer.id, receivingTeamId: recipient.id, proposedById: user.id };
      const old = new Date(Date.now() - 60_000);
      const [expired, pending, withdrawn] = await Promise.all([
        prisma.trade.create({ data: { ...scope, expiresAt: old } }),
        prisma.trade.create({ data: { ...scope, expiresAt: new Date(Date.now() + 60_000) } }),
        prisma.trade.create({ data: { ...scope, expiresAt: old, status: "WITHDRAWN" } }),
      ]);
      const url = "http://localhost/api/sync/trades";
      expect((await GET(new NextRequest(url))).status).toBe(401);
      const run = () => GET(new NextRequest(url, { headers: { authorization: "Bearer local-trade-test" } }));
      expect((await run()).status).toBe(200);
      const status = (id: string) => prisma.trade.findUniqueOrThrow({ where: { id } });
      const expiredRow = await status(expired.id);
      expect(expiredRow).toMatchObject({ status: "EXPIRED", respondedAt: expect.any(Date) });
      expect(await status(pending.id)).toMatchObject({ status: "PENDING" });
      expect(await status(withdrawn.id)).toMatchObject({ status: "WITHDRAWN" });
      expect(await (await run()).json()).toEqual({ expired: 0 });
      expect((await status(expired.id)).respondedAt).toEqual(expiredRow.respondedAt);
    } finally {
      await prisma.league.delete({ where: { id: league.id } });
      await prisma.user.deleteMany({ where: { id: { in: [user.id, receiver.id] } } });
    }
  });
});
