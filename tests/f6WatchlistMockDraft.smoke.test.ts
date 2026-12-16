import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getServerSession } from "next-auth";
import {
  buildMockDraftRecap,
  createMockDraft,
  simRemainingMockDraft,
  type MockDraftPlayer,
} from "@/lib/draft/mock";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));

const testUrl = process.env.TEST_DATABASE_URL;
const localDb =
  !!testUrl && ["localhost", "127.0.0.1"].includes(new URL(testUrl).hostname);

describe.skipIf(!localDb)("F6 watchlist persistence and zero-write mock draft against PostgreSQL", () => {
  let db: PrismaClient;
  let getWatchlist: typeof import("@/app/api/leagues/[id]/watchlist/route").GET;
  let postWatchlist: typeof import("@/app/api/leagues/[id]/watchlist/route").POST;
  let deleteWatchlist: typeof import("@/app/api/leagues/[id]/watchlist/route").DELETE;
  let getMockDraft: typeof import("@/app/api/leagues/[id]/mock-draft/route").GET;

  let owner: { id: string; email: string };
  let guest: { id: string; email: string };
  let leagueId: string;
  const stamp = randomUUID().slice(0, 8);
  const playerIds = [
    `f6-qb-${stamp}`,
    `f6-rb-${stamp}`,
    `f6-wr-${stamp}`,
    `f6-te-${stamp}`,
  ];

  beforeAll(async () => {
    process.env.DATABASE_URL = testUrl;
    process.env.DIRECT_URL = testUrl;
    db = new PrismaClient();
    ({
      GET: getWatchlist,
      POST: postWatchlist,
      DELETE: deleteWatchlist,
    } = await import("@/app/api/leagues/[id]/watchlist/route"));
    ({ GET: getMockDraft } = await import(
      "@/app/api/leagues/[id]/mock-draft/route"
    ));

    [owner, guest] = await Promise.all([
      db.user.create({ data: { email: `f6-owner-${stamp}@example.com` } }),
      db.user.create({ data: { email: `f6-guest-${stamp}@example.com` } }),
    ]);

    const league = await db.league.create({
      data: {
        name: `F6 Smoke League ${stamp}`,
        season: 2998,
        createdById: owner.id,
        maxTeams: 4,
        settings: { create: {} },
        memberships: {
          create: [
            { userId: owner.id, role: "COMMISSIONER" },
            { userId: guest.id, role: "MEMBER" },
          ],
        },
        teams: {
          create: [
            { name: "Owner Squad", userId: owner.id },
            { name: "Guest Squad", userId: guest.id },
          ],
        },
      },
    });
    leagueId = league.id;

    await db.player.createMany({
      data: [
        {
          externalPlayerId: playerIds[0],
          fullName: `Mock QB ${stamp}`,
          position: "QB",
          nflTeam: "KC",
          injuryStatus: "Questionable",
          active: true,
        },
        {
          externalPlayerId: playerIds[1],
          fullName: `Mock RB ${stamp}`,
          position: "RB",
          nflTeam: "BUF",
          active: true,
        },
        {
          externalPlayerId: playerIds[2],
          fullName: `Mock WR ${stamp}`,
          position: "WR",
          nflTeam: "MIA",
          active: true,
        },
        {
          externalPlayerId: playerIds[3],
          fullName: `Mock TE ${stamp}`,
          position: "TE",
          nflTeam: "DET",
          active: true,
        },
      ],
    });
  });

  afterAll(async () => {
    if (!db) return;
    await db.league.deleteMany({ where: { id: leagueId } });
    await db.player.deleteMany({
      where: { externalPlayerId: { in: playerIds } },
    });
    await db.user.deleteMany({ where: { id: { in: [owner.id, guest.id] } } });
    await db.$disconnect();
  });

  it("persists watchlist entries per user and league, and removes them cleanly", async () => {
    vi.mocked(getServerSession).mockResolvedValue({
      user: { email: owner.email },
    } as never);

    const addRes = await postWatchlist(
      new NextRequest(`http://localhost/api/leagues/${leagueId}/watchlist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ externalPlayerId: playerIds[0] }),
      }),
      { params: Promise.resolve({ id: leagueId }) },
    );
    expect(addRes.status).toBe(200);

    // Owner sees their saved player with weekly cue + projection metadata
    const listOwner = await getWatchlist(
      new NextRequest(`http://localhost/api/leagues/${leagueId}/watchlist`),
      { params: Promise.resolve({ id: leagueId }) },
    );
    expect(listOwner.status).toBe(200);
    const ownerPayload = await listOwner.json();
    expect(ownerPayload.entries.map((e: { externalPlayerId: string }) => e.externalPlayerId)).toContain(
      playerIds[0],
    );

    // Guest has an isolated watchlist and does not see owner's entries
    vi.mocked(getServerSession).mockResolvedValue({
      user: { email: guest.email },
    } as never);
    const listGuest = await getWatchlist(
      new NextRequest(`http://localhost/api/leagues/${leagueId}/watchlist`),
      { params: Promise.resolve({ id: leagueId }) },
    );
    expect(listGuest.status).toBe(200);
    const guestPayload = await listGuest.json();
    expect(guestPayload.entries).toHaveLength(0);

    // Owner deletes the entry
    vi.mocked(getServerSession).mockResolvedValue({
      user: { email: owner.email },
    } as never);
    const delRes = await deleteWatchlist(
      new NextRequest(
        `http://localhost/api/leagues/${leagueId}/watchlist?externalPlayerId=${encodeURIComponent(playerIds[0])}`,
        { method: "DELETE" },
      ),
      { params: Promise.resolve({ id: leagueId }) },
    );
    expect(delRes.status).toBe(200);

    const afterDelete = await getWatchlist(
      new NextRequest(`http://localhost/api/leagues/${leagueId}/watchlist`),
      { params: Promise.resolve({ id: leagueId }) },
    );
    const afterPayload = await afterDelete.json();
    expect(afterPayload.entries).toHaveLength(0);
  });

  it("loads mock draft pool and simulates a full draft with zero writes to real league tables", async () => {
    vi.mocked(getServerSession).mockResolvedValue({
      user: { email: owner.email },
    } as never);

    const beforeCounts = {
      drafts: await db.draft.count({ where: { leagueId } }),
      picks: await db.draftPick.count({ where: { draft: { leagueId } } }),
      rosters: await db.rosterSlot.count({ where: { team: { leagueId } } }),
      txns: await db.transaction.count({ where: { leagueId } }),
    };

    const res = await getMockDraft(
      new NextRequest(`http://localhost/api/leagues/${leagueId}/mock-draft`),
      { params: Promise.resolve({ id: leagueId }) },
    );
    expect(res.status).toBe(200);
    const payload = await res.json();
    expect(payload.players.length).toBeGreaterThanOrEqual(4);

    const pool: MockDraftPlayer[] = payload.players;
    const state = createMockDraft(
      {
        teamCount: 2,
        totalRounds: 2,
        userSeat: 1,
        draftType: "SNAKE",
        settings: payload.settings,
      },
      pool,
    );
    const completed = simRemainingMockDraft(state, pool);
    const recap = buildMockDraftRecap(completed, pool);
    expect(completed.status).toBe("COMPLETED");
    expect(recap.userTeam.picksCount).toBe(2);

    const afterCounts = {
      drafts: await db.draft.count({ where: { leagueId } }),
      picks: await db.draftPick.count({ where: { draft: { leagueId } } }),
      rosters: await db.rosterSlot.count({ where: { team: { leagueId } } }),
      txns: await db.transaction.count({ where: { leagueId } }),
    };
    expect(afterCounts).toEqual(beforeCounts);
  });
});
