export interface SnapshotScore {
  matchupId: string;
  week: number;
  homeScore: number | null;
  awayScore: number | null;
  isComplete: boolean;
  scoreCorrectedAt: string | null;
  updatedAt: string;
}

export interface ScoreSnapshot {
  asOf: string;
  scores: SnapshotScore[];
}

export const SNAPSHOT_STALE_MS = 90_000;
const PROVISIONAL_STALE_MS = 180_000;

export function scoreStatus(
  score: Pick<SnapshotScore, "homeScore" | "awayScore" | "isComplete" | "scoreCorrectedAt">,
  scoreAgeMs: number,
  snapshotStale: boolean,
): { label: "Final" | "Final · Stat-corrected" | "Provisional" | "Scheduled"; stale: boolean } {
  const hasScore = score.homeScore !== null || score.awayScore !== null;
  const label = score.isComplete
    ? score.scoreCorrectedAt ? "Final · Stat-corrected" : "Final"
    : hasScore ? "Provisional" : "Scheduled";
  return {
    label,
    stale: hasScore && (snapshotStale || (!score.isComplete && scoreAgeMs >= PROVISIONAL_STALE_MS)),
  };
}
