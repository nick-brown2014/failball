import { describe, expect, it } from "vitest";
import { scoreStatus } from "@/lib/realtime/liveScoreState";

const score = { homeScore: 0, awayScore: 4, isComplete: false, scoreCorrectedAt: null };

describe("score status", () => {
  it("distinguishes not-yet-scored matchups from provisional zero scores", () => {
    expect(scoreStatus({ ...score, homeScore: null, awayScore: null }, 0, true))
      .toEqual({ label: "Scheduled", stale: false });
    expect(scoreStatus(score, 179_999, false)).toEqual({ label: "Provisional", stale: false });
  });

  it("marks provisional values stale when either the snapshot or the ingestion is stale", () => {
    expect(scoreStatus(score, 180_000, false)).toEqual({ label: "Provisional", stale: true });
    expect(scoreStatus(score, 0, true)).toEqual({ label: "Provisional", stale: true });
  });

  it("keeps confirmed final values fresh despite their age and marks a final correction", () => {
    const final = { ...score, isComplete: true };
    expect(scoreStatus(final, 1_000_000, false)).toEqual({ label: "Final", stale: false });
    expect(scoreStatus({ ...final, scoreCorrectedAt: "2026-12-14T10:00:00Z" }, 0, true))
      .toEqual({ label: "Final · Stat-corrected", stale: true });
  });
});
