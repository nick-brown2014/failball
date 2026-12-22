import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getServerSession } from "next-auth";
import { resolveInvite } from "@/lib/invites";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/players", () => ({ getPlayerMap: async () => new Map() }));

const testUrl = process.env.TEST_DATABASE_URL;
const localDb = !!testUrl && ["localhost", "127.0.0.1"].includes(new URL(testUrl).hostname);

describe.skipIf(!localDb)("invite join against PostgreSQL", () => {
  let db: PrismaClient;
  let join: typeof import("@/app/api/leagues/join/route").POST;
  let saveLineup: typeof import("@/app/api/leagues/[id]/teams/[teamId]/lineup/route").PUT;
  let getLeague: typeof import("@/app/api/leagues/[id]/route").GET;
  let leagueId: string;
  let lineupLeagueId: string;
  let ownerId: string;
  let guest: { id: string; email: string };
  let other: { id: string; email: string };
  const stamp = randomUUID();
  const [valid, expired, exhausted] = [0, 8, 16].map((offset) => stamp.replaceAll("-", "").slice(offset, offset + 8).toUpperCase());

  beforeAll(async () => {
    process.env.DATABASE_URL = testUrl;
    process.env.DIRECT_URL = testUrl;
    db = new PrismaClient();
    ({ POST: join } = await import("@/app/api/leagues/join/route"));
    ({ PUT: saveLineup } = await import("@/app/api/leagues/[id]/teams/[teamId]/lineup/route"));
    ({ GET: getLeague } = await import("@/app/api/leagues/[id]/route"));
    const [owner, member, remaining] = await Promise.all(["owner", "guest", "other"].map((name) =>
      db.user.create({ data: { email: `invite-${name}-${stamp}@example.com` } })
    ));
    ownerId = owner.id;
    guest = member;
    other = remaining;
    const league = await db.league.create({
      data: {
        name: "Invite smoke league", season: 2997, createdById: ownerId, maxTeams: 2,
        settings: { create: {} },
        memberships: { create: { userId: ownerId, role: "COMMISSIONER" } },
        teams: { create: { name: "Commissioner team", userId: ownerId } },
        invites: { create: [
          { code: valid, createdById: ownerId },
          { code: expired, createdById: ownerId, expiresAt: new Date(0) },
          { code: exhausted, createdById: ownerId, maxUses: 1, usedCount: 1 },
        ] },
      },
    });
    leagueId = league.id;
  });

  afterAll(async () => {
    await db.league.deleteMany({ where: { id: { in: [leagueId, lineupLeagueId].filter(Boolean) } } });
    await db.user.deleteMany({ where: { email: { endsWith: `-${stamp}@example.com` } } });
    await db.$disconnect();
  });

  it("resolves invalid, expired, exhausted and already-joined invites and does not oversubscribe the last spot", async () => {
    expect((await resolveInvite(db, "", guest.id)).state).toBe("INVITE_NOT_FOUND");
    expect((await resolveInvite(db, expired, guest.id)).state).toBe("INVITE_EXPIRED");
    expect((await resolveInvite(db, exhausted, guest.id)).state).toBe("INVITE_EXHAUSTED");
    expect(await resolveInvite(db, expired, ownerId)).toMatchObject({ state: "ALREADY_MEMBER", league: { id: leagueId } });
    expect((await resolveInvite(db, ` ${valid.toLowerCase()} `, guest.id)).state).toBe("READY");

    const users = [guest, other];
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: guest }).mockResolvedValueOnce({ user: other });
    const request = () => new NextRequest("http://localhost/api/leagues/join", {
      method: "POST", body: JSON.stringify({ code: valid, teamName: "Guest Team" }),
    });
    const responses = await Promise.all([join(request()), join(request())]);
    const winnerIndex = responses.findIndex((response) => response.status === 201);
    expect(winnerIndex).toBeGreaterThanOrEqual(0);
    expect(responses[1 - winnerIndex].status).toBe(409);
    expect(await responses[1 - winnerIndex].json()).toMatchObject({ code: "LEAGUE_FULL" });
    expect((await db.leagueInvite.findUniqueOrThrow({ where: { code: valid } })).usedCount).toBe(1);
    expect((await resolveInvite(db, valid, users[winnerIndex].id)).state).toBe("ALREADY_MEMBER");
  });

  it("marks the matching email invite accepted when its dedicated code is used to join", async () => {
    const suffix = randomUUID().replaceAll("-", "");
    const [otherCode, guestCode] = [suffix.slice(0, 8), suffix.slice(8, 16)].map((part) => part.toUpperCase());
    const league = await db.league.create({
      data: {
        name: "Email invite league", season: 2997, createdById: ownerId,
        memberships: { create: { userId: ownerId, role: "COMMISSIONER" } },
        teams: { create: { name: "Commissioner team", userId: ownerId } },
      },
    });
    const [otherInvite, guestInvite] = await Promise.all([
      db.leagueInvite.create({ data: { leagueId: league.id, code: otherCode, createdById: ownerId, maxUses: 1 } }),
      db.leagueInvite.create({ data: { leagueId: league.id, code: guestCode, createdById: ownerId, maxUses: 1 } }),
    ]);
    await Promise.all([
      db.leagueEmailInvite.create({ data: { leagueId: league.id, email: other.email.toLowerCase(), inviteId: otherInvite.id, invitedById: ownerId } }),
      db.leagueEmailInvite.create({ data: { leagueId: league.id, email: guest.email.toLowerCase(), inviteId: guestInvite.id, invitedById: ownerId } }),
    ]);
    try {
      vi.mocked(getServerSession).mockResolvedValue({ user: other });
      const response = await join(new NextRequest("http://localhost/api/leagues/join", {
        method: "POST", body: JSON.stringify({ code: otherCode, teamName: "Other Team" }),
      }));
      expect(response.status).toBe(201);
      const accepted = await db.leagueEmailInvite.findUniqueOrThrow({ where: { inviteId: otherInvite.id } });
      expect(accepted.acceptedAt).not.toBeNull();
      const stillPending = await db.leagueEmailInvite.findUniqueOrThrow({ where: { inviteId: guestInvite.id } });
      expect(stillPending.acceptedAt).toBeNull();
    } finally {
      await db.league.delete({ where: { id: league.id } });
    }
  });

  it("marks the member lineup after a successful save, not when the lineup is seeded", async () => {
    const league = await db.league.create({
      data: {
        name: "Lineup onboarding league", season: 2997, createdById: ownerId,
        settings: { create: {} },
        memberships: { create: { userId: guest.id } },
        teams: { create: { name: "Lineup Team", userId: guest.id } },
        drafts: { create: { status: "COMPLETED" } },
      },
      include: { teams: true },
    });
    lineupLeagueId = league.id;
    const [team] = league.teams;
    await db.rosterSlot.create({
      data: { teamId: team.id, externalPlayerId: "QB:INVITE", position: "QB", acquiredVia: "DRAFT" },
    });
    await db.lineupSnapshot.create({
      data: { teamId: team.id, season: 2997, week: 1, externalPlayerId: "QB:INVITE", position: "QB", slot: "QB" },
    });
    vi.mocked(getServerSession).mockResolvedValue({ user: guest });
    const overviewRequest = new Request(`http://localhost/api/leagues/${lineupLeagueId}`);
    const overview = () => getLeague(overviewRequest, { params: Promise.resolve({ id: lineupLeagueId }) });
    expect(await (await overview()).json()).toMatchObject({ onboarding: { lineupSet: false } });
    const response = await saveLineup(new Request(`${overviewRequest.url}/teams/${team.id}/lineup`, {
      method: "PUT", body: JSON.stringify({ assignments: [{ externalPlayerId: "QB:INVITE", slot: "QB" }] }),
    }), { params: Promise.resolve({ id: lineupLeagueId, teamId: team.id }) });
    expect(response?.status).toBe(200);
    expect(await (await overview()).json()).toMatchObject({ onboarding: { lineupSet: true } });
  });

  it("returns a retryable conflict when a league stays locked", async () => {
    const code = stamp.replaceAll("-", "").slice(24).toUpperCase();
    const league = await db.league.create({
      data: {
        name: "Contended invite league", season: 2997, createdById: ownerId,
        invites: { create: { code, createdById: ownerId } },
      },
    });
    const request = () => new NextRequest("http://localhost/api/leagues/join", {
      method: "POST", body: JSON.stringify({ code, teamName: "Guest Team" }),
    });
    try {
      vi.mocked(getServerSession).mockResolvedValueOnce({ user: guest }).mockResolvedValueOnce({ user: guest });
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "leagues" WHERE id = ${league.id} FOR NO KEY UPDATE`;
        const response = await join(request());
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({ code: "JOIN_CONFLICT" });
      });
      expect((await join(request())).status).toBe(201);
      expect((await db.leagueInvite.findUniqueOrThrow({ where: { code } })).usedCount).toBe(1);
    } finally {
      await db.league.delete({ where: { id: league.id } });
    }
  });
});
