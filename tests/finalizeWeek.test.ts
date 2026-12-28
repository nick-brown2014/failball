import { beforeEach, describe, expect, it, vi } from "vitest";
import { isWeekFinalizable } from "@/lib/schedule/finalizeWeek";

const prisma = vi.hoisted(() => ({
  game: { groupBy: vi.fn() },
  playerWeekStats: { count: vi.fn() },
}));

vi.mock("@/lib/prisma", () => ({ default: prisma }));

describe("isWeekFinalizable", () => {
  const week = { season: 2026, week: 16 };

  beforeEach(() => {
    vi.resetAllMocks();
    prisma.game.groupBy.mockResolvedValue([{ status: "FINAL", _count: { _all: 2 } }]);
  });

  it("requires imported stats even when every game is final", async () => {
    prisma.playerWeekStats.count.mockResolvedValue(0);

    await expect(isWeekFinalizable(week)).resolves.toEqual({
      ok: false, reason: "no player stats imported for this week yet",
    });
    expect(prisma.playerWeekStats.count).toHaveBeenCalledWith({ where: week });
  });

  it("allows finalization when games are final and stats exist", async () => {
    prisma.playerWeekStats.count.mockResolvedValue(1);

    await expect(isWeekFinalizable(week)).resolves.toEqual({ ok: true });
  });

  it("still requires charting when requested", async () => {
    prisma.playerWeekStats.count.mockResolvedValueOnce(1).mockResolvedValueOnce(1);

    await expect(isWeekFinalizable({ ...week, requireFinalStats: true })).resolves.toEqual({
      ok: false, reason: "1 stat row(s) awaiting charting",
    });
    expect(prisma.playerWeekStats.count).toHaveBeenLastCalledWith({
      where: { ...week, isFinal: false },
    });
  });
});
