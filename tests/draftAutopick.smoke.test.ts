import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as runDraftCron } from "@/app/api/sync/drafts/route";
import { makeDraftPick, settleExpiredDraftPicks, undoDraftPick } from "@/lib/draft/service";
import prisma from "@/lib/prisma";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const season = 2981;

describe.skipIf(!TEST_DATABASE_URL)("draft autopick with Postgres", () => {
  const prefix = `draft-${crypto.randomUUID()}`;
  const ids = ["manual", "queue", "ranked", "ranked-2", "inactive"].map((name) => `${prefix}-${name}`);
  const [manual, queued, ranked, ranked2, inactive] = ids;
  let userId: string;
  let teamId: string;
  let leagueId: string;
  let draftId: string;

  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
    const user = await prisma.user.create({ data: { email: `${prefix}@example.test` } });
    userId = user.id;
    await prisma.player.createMany({
      data: ids.map((externalPlayerId) => ({
        externalPlayerId, fullName: externalPlayerId,
        position: [ranked, ranked2, inactive].includes(externalPlayerId) ? "RB" : "QB",
        active: externalPlayerId !== inactive,
      })),
    });
    await prisma.playerProjection.createMany({
      data: [[ranked, 50], [ranked2, 100], [inactive, 1]].map(([externalPlayerId, adp]) => ({
        externalPlayerId: String(externalPlayerId), source: "rotowire", season, week: 0,
        position: "RB", nflTeam: "KC", yearsExp: 3,
        stats: { adp_half_ppr: adp },
      })),
    });
  });

  beforeEach(async () => {
    const league = await prisma.league.create({
      data: { name: prefix, season, createdById: userId, settings: { create: {} } },
    });
    leagueId = league.id;
    const team = await prisma.team.create({ data: { leagueId, userId, name: "Draft Team" } });
    teamId = team.id;
    const draft = await prisma.draft.create({
      data: {
        leagueId, status: "IN_PROGRESS", secondsPerPick: 5, totalRounds: 3,
        pickDeadline: new Date(Date.now() + 60_000),
        draftOrder: { create: { teamId, position: 1 } },
        queue: { create: [
          { teamId, position: 1, externalPlayerId: inactive },
          { teamId, position: 2, externalPlayerId: queued },
        ] },
      },
    });
    draftId = draft.id;
  });

  afterEach(async () => {
    await prisma.league.deleteMany({ where: { id: leagueId } });
  });

  afterAll(async () => {
    if (userId) await prisma.user.delete({ where: { id: userId } });
    await prisma.playerProjection.deleteMany({ where: { externalPlayerId: { in: ids } } });
    await prisma.player.deleteMany({ where: { externalPlayerId: { in: ids } } });
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  });

  it("commits a single pick and roster slot across competing expiry and manual requests", async () => {
    await prisma.draft.update({ where: { id: draftId }, data: { pickDeadline: new Date(Date.now() - 1000) } });
    const manualPick = makeDraftPick({ draftId, teamId, externalPlayerId: manual, expectedPick: 1 });
    const [manualResult, autoA, autoB] = await Promise.allSettled([
      manualPick, settleExpiredDraftPicks(draftId), settleExpiredDraftPicks(draftId),
    ]);
    expect(manualResult).toMatchObject({ status: "rejected", reason: { code: "STALE_PICK" } });
    expect(autoA.status).toBe("fulfilled");
    expect(autoB.status).toBe("fulfilled");
    expect(await prisma.draftPick.findMany({ where: { draftId } })).toMatchObject([
      { pickNumber: 1, externalPlayerId: queued, isAutopick: true },
    ]);
    expect(await prisma.rosterSlot.findMany({ where: { teamId } })).toMatchObject([{ externalPlayerId: queued }]);
    expect(await prisma.transaction.count({ where: { leagueId, type: "DRAFT" } })).toBe(1);
    expect(await prisma.draftQueueEntry.findMany({ where: { draftId } })).toMatchObject([{ externalPlayerId: inactive }]);
  });

  it("lets at most one valid attempt win when manual and opt-in autopick overlap", async () => {
    await prisma.draftOrder.updateMany({ where: { draftId }, data: { autopickEnabled: true } });
    // One pick only, so opt-in autopick cannot consume a later turn.
    await prisma.draft.update({ where: { id: draftId }, data: { totalRounds: 1 } });
    const [manualResult, autoResult] = await Promise.allSettled([
      makeDraftPick({ draftId, teamId, externalPlayerId: manual, expectedPick: 1 }),
      settleExpiredDraftPicks(draftId),
    ]);
    expect(autoResult.status).toBe("fulfilled");
    const picks = await prisma.draftPick.findMany({ where: { draftId } });
    expect(picks).toMatchObject([{
      pickNumber: 1,
      externalPlayerId: manualResult.status === "fulfilled" ? manual : queued,
    }]);
    expect(await prisma.rosterSlot.findMany({ where: { teamId } })).toMatchObject([
      { externalPlayerId: picks[0].externalPlayerId },
    ]);
  });

  it("does not advance when paused, even with an expired deadline and opt-in autopick", async () => {
    await prisma.draft.update({
      where: { id: draftId }, data: { status: "PAUSED", pickDeadline: new Date(0) },
    });
    await prisma.draftOrder.updateMany({ where: { draftId }, data: { autopickEnabled: true } });
    expect(await settleExpiredDraftPicks(draftId)).toEqual([]);
    await expect(makeDraftPick({ draftId, teamId, externalPlayerId: manual, expectedPick: 1 }))
      .rejects.toMatchObject({ code: "DRAFT_NOT_IN_PROGRESS" });
    expect(await prisma.draftPick.count({ where: { draftId } })).toBe(0);
    expect(await prisma.rosterSlot.count({ where: { teamId } })).toBe(0);
  });

  it("requires the commissioner and latest pick, then restores the roster, queue and clock atomically", async () => {
    await makeDraftPick({ draftId, teamId, externalPlayerId: queued, expectedPick: 1 });
    const pick = await prisma.draftPick.findFirstOrThrow({ where: { draftId } });
    const correction = { leagueId, draftId, expectedPickId: pick.id, actorId: userId, reason: "Wrong player selected" };
    await expect(undoDraftPick(correction)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await prisma.leagueMembership.create({ data: { leagueId, userId, role: "COMMISSIONER" } });
    await expect(undoDraftPick({ ...correction, expectedPickId: "stale" })).rejects.toMatchObject({ code: "STALE_PICK" });
    await prisma.lineupSnapshot.create({
      data: { teamId, season, week: 1, externalPlayerId: queued, position: "QB", slot: "QB" },
    });
    await expect(undoDraftPick(correction)).resolves.toMatchObject({ status: "PAUSED", currentPick: 1, pickDeadline: null });
    expect(await prisma.draftPick.count({ where: { draftId } })).toBe(0);
    expect(await prisma.rosterSlot.count({ where: { teamId } })).toBe(0);
    expect(await prisma.lineupSnapshot.count({ where: { teamId } })).toBe(0);
    expect(await prisma.draftQueueEntry.findMany({ where: { draftId, externalPlayerId: queued } })).toMatchObject([{ position: 2 }]);
    expect(await prisma.transaction.findMany({ where: { leagueId }, orderBy: { processedAt: "asc" } })).toMatchObject([
      { action: expect.stringContaining("Drafted") },
      { action: expect.stringContaining("Undid draft pick 1"), notes: expect.stringContaining(correction.reason) },
    ]);
    expect(await settleExpiredDraftPicks(draftId)).toEqual([]);
  });

  it("settles every elapsed clock in order via the authenticated cron, without a client", async () => {
    await prisma.draft.update({ where: { id: draftId }, data: { pickDeadline: new Date(Date.now() - 15_000) } });
    vi.stubEnv("CRON_SECRET", "local-test-secret");
    const cronUrl = "http://localhost/api/sync/drafts";
    expect((await runDraftCron(new NextRequest(cronUrl))).status).toBe(401);
    const run = () => runDraftCron(new NextRequest(cronUrl, {
      headers: { authorization: "Bearer local-test-secret" },
    }));
    expect((await run()).status).toBe(200);
    expect(await prisma.draftPick.findMany({ where: { draftId }, orderBy: { pickNumber: "asc" } }))
      .toMatchObject([queued, ranked, ranked2].map((externalPlayerId, index) => ({
        externalPlayerId, pickNumber: index + 1, isAutopick: true,
      })));
    expect(await prisma.draft.findUnique({ where: { id: draftId } })).toMatchObject({
      status: "COMPLETED", pickDeadline: null,
    });
    expect(await (await run()).json()).toMatchObject({ picks: 0 });
  });
});
