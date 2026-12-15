"use client";

import ScoreStatusBadge from "@/components/ScoreStatusBadge";
import { scoreStatus } from "@/lib/realtime/liveScoreState";
import { useLiveScores } from "@/lib/realtime/useLiveScores";

export default function LiveScoreTicker({ leagueId }: { leagueId: string }) {
  const { scores, snapshotStale, scoreAgeMs, forbidden } = useLiveScores(leagueId);

  return (
    <div className="rounded border border-gray-200 p-4">
      {scores.length === 0 ? (
        <p className="text-sm text-gray-500">{forbidden ? "Access denied." : "No scores available yet."}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {scores.map((matchup) => (
            <li key={matchup.matchupId} className="flex justify-between gap-4">
              <span>Week {matchup.week}</span>
              <ScoreStatusBadge {...scoreStatus(matchup, scoreAgeMs(matchup.updatedAt), snapshotStale)} />
              <span className="font-mono">
                {matchup.homeScore?.toFixed(2) ?? "—"} - {matchup.awayScore?.toFixed(2) ?? "—"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
