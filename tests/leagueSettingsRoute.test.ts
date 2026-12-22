import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  user: { findUnique: vi.fn() },
  leagueMembership: { findUnique: vi.fn() },
  league: { findUnique: vi.fn(), update: vi.fn() },
  leagueSettings: { findUnique: vi.fn(), update: vi.fn() },
  team: { count: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ default: mocks }));

import { GET, PATCH } from "@/app/api/leagues/[id]/settings/route";

const params = { params: Promise.resolve({ id: "league-1" }) };
const url = "http://localhost/api/leagues/league-1/settings";

const get = () => GET(new NextRequest(url), params);
const patch = (body: unknown) =>
  PATCH(
    new NextRequest(url, {
      method: "PATCH",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    }),
    params,
  );

const settingsRow = {
  id: "settings-1",
  leagueId: "league-1",
  playoffTeams: 4,
  rosterSize: 15,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue({ user: { email: "owner@example.test" } });
  mocks.user.findUnique.mockResolvedValue({ id: "owner" });
  mocks.leagueMembership.findUnique.mockResolvedValue({ role: "COMMISSIONER" });
  mocks.league.findUnique.mockResolvedValue({
    id: "league-1",
    maxTeams: 6,
    _count: { teams: 6 },
  });
  mocks.leagueSettings.findUnique.mockResolvedValue(settingsRow);
  mocks.league.update.mockResolvedValue({});
  mocks.leagueSettings.update.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({
      ...settingsRow,
      ...data,
    }),
  );
  mocks.team.count.mockResolvedValue(6);
  mocks.$transaction.mockImplementation(
    async (callback: (tx: unknown) => Promise<unknown>) => callback(mocks),
  );
});

describe("league settings maxTeams", () => {
  it("lets the commissioner raise maxTeams above the current team count", async () => {
    const response = await patch({ maxTeams: 10 });

    expect(response.status).toBe(200);
    expect(mocks.league.update).toHaveBeenCalledWith({
      where: { id: "league-1" },
      data: { maxTeams: 10 },
    });
    const body = await response.json();
    expect(body.settings.maxTeams).toBe(10);
    expect(body.teamCount).toBe(6);
  });

  it("rejects maxTeams below the number of teams already joined", async () => {
    const response = await patch({ maxTeams: 4 });

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.details).toEqual([
      {
        field: "maxTeams",
        message: "6 teams have already joined, so the league needs at least 6 spots",
      },
    ]);
    expect(mocks.leagueSettings.update).not.toHaveBeenCalled();
  });

  it("rejects maxTeams outside the 4-20 range", async () => {
    for (const maxTeams of [3, 21]) {
      const response = await patch({ maxTeams });
      expect(response.status).toBe(400);
      const body = await response.json();
      expect(body.details).toEqual([
        { field: "maxTeams", message: "Must be an integer between 4 and 20" },
      ]);
    }
    expect(mocks.league.update).not.toHaveBeenCalled();
    expect(mocks.$transaction).not.toHaveBeenCalled();
  });

  it("rejects playoffTeams that exceed the effective team count", async () => {
    const both = await patch({ maxTeams: 6, playoffTeams: 8 });
    expect(both.status).toBe(400);
    expect((await both.json()).details).toEqual([
      {
        field: "maxTeams",
        message: "Playoff teams can't exceed the number of teams (6)",
      },
    ]);

    const playoffOnly = await patch({ playoffTeams: 8 });
    expect(playoffOnly.status).toBe(400);
    expect((await playoffOnly.json()).details).toEqual([
      {
        field: "playoffTeams",
        message: "Playoff teams can't exceed the number of teams (6)",
      },
    ]);
    expect(mocks.$transaction).not.toHaveBeenCalled();
  });

  it("forbids non-commissioners from changing settings", async () => {
    mocks.leagueMembership.findUnique.mockResolvedValue({ role: "MEMBER" });

    const response = await patch({ maxTeams: 10 });

    expect(response.status).toBe(403);
    expect(mocks.$transaction).not.toHaveBeenCalled();
    expect(mocks.leagueSettings.update).not.toHaveBeenCalled();
  });

  it("returns maxTeams and the current team count on GET", async () => {
    const response = await get();

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.settings.maxTeams).toBe(6);
    expect(body.teamCount).toBe(6);
    expect(body.role).toBe("COMMISSIONER");
  });
});
