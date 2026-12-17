"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import ScoreStatusBadge from "@/components/ScoreStatusBadge";
import {
  InjuryPill,
  KickoffByeBadge,
  ProjectionBadge,
} from "@/components/players/WeeklyCues";
import type {
  WeeklyPlayerCue,
  WeeklyProjectionSummary,
} from "@/lib/projections/weekly";
import { scoreStatus } from "@/lib/realtime/liveScoreState";
import { useLiveScores } from "@/lib/realtime/useLiveScores";

interface BreakdownEntry {
  field: string;
  count: number;
  pointsPer: number;
  points: number;
}

interface MatchupPlayer {
  externalPlayerId: string;
  name: string;
  position: string;
  nflTeam: string | null;
  injuryStatus?: string | null;
  lineupSlot: string;
  isStarter: boolean;
  points: number;
  breakdown: BreakdownEntry[];
  cue?: WeeklyPlayerCue | null;
  projection?: WeeklyProjectionSummary | null;
}

interface MatchupSide {
  teamId: string;
  teamName: string;
  players: MatchupPlayer[];
  projectedStarterTotal?: number | null;
}

interface MatchupDetail {
  matchup: {
    id: string;
    season: number;
    week: number;
    isPlayoff: boolean;
    isComplete: boolean;
    homeScore: number | null;
    awayScore: number | null;
    scoreCorrectedAt: string | null;
  };
  home: MatchupSide;
  away: MatchupSide;
}

function humanizeField(field: string): string {
  const words = field
    .replace(/([A-Z])/g, " $1")
    .replace(/([A-Za-z])(\d)/g, "$1 $2")
    .replace(/(\d)([A-Za-z])/g, "$1 $2")
    .trim()
    .split(/\s+/);
  return words
    .map((word) => {
      const lower = word.toLowerCase();
      if (["qb", "rb", "pc", "st", "def"].includes(lower)) return lower.toUpperCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

function PlayerRow({
  player,
  expanded,
  onToggle,
}: {
  player: MatchupPlayer;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <li
      className="matchup-player"
      data-starter={player.isStarter}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="matchup-player-toggle"
      >
        <span className="min-w-0">
          <span className="block break-words font-semibold">
            {player.name}
            {!player.isStarter && (
              <span className="ml-2 text-xs font-normal text-gray-500">Bench</span>
            )}
          </span>
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {player.lineupSlot} <span aria-hidden="true">•</span> {player.position}
            {player.nflTeam && (
              <>
                {" "}
                <span aria-hidden="true">•</span> {player.nflTeam}
              </>
            )}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="score text-lg font-bold">{player.points.toFixed(2)}</span>
          <span className="text-xs text-gray-400">{expanded ? "−" : "+"}</span>
        </span>
      </button>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <InjuryPill status={player.injuryStatus ?? player.cue?.injuryStatus} />
        <KickoffByeBadge cue={player.cue} />
      </div>
      <div className="mt-1">
        <ProjectionBadge projection={player.projection} />
      </div>
      {expanded && (
        <div className="mt-3 border-t border-gray-200 pt-3 dark:border-gray-700">
          {player.breakdown.length === 0 ? (
            <p className="text-xs text-gray-500">No scoring events yet.</p>
          ) : (
            <ul className="space-y-1 text-xs text-gray-600 dark:text-gray-300">
              {player.breakdown.map((entry) => (
                <li
                  key={`${entry.field}-${entry.count}-${entry.points}`}
                  className="flex justify-between gap-3"
                >
                  <span>
                    {humanizeField(entry.field)}: {entry.count} ×{" "}
                    {entry.pointsPer.toFixed(2)}
                  </span>
                  <span className="font-medium">{entry.points.toFixed(2)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

function TeamColumn({ side, score }: { side: MatchupSide; score: number | null }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const starters = side.players.filter((player) => player.isStarter);
  const bench = side.players.filter((player) => !player.isStarter);

  return (
    <section className="matchup-side">
      <div className="matchup-team-header">
        <div className="min-w-0">
          <h2 className="break-words text-base font-bold sm:text-xl">{side.teamName}</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Starting lineup
            {side.projectedStarterTotal != null && (
              <span className="block font-medium text-link">
                · Proj {side.projectedStarterTotal.toFixed(2)}
              </span>
            )}
          </p>
        </div>
        <p className="score matchup-total">{score === null ? "—" : score.toFixed(2)}</p>
        <p className="ui-eyebrow">Failball points</p>
      </div>
      <div className="matchup-group">
        <h3 className="gameday-section-label">Starters <span>{starters.length} active</span></h3>
        <ul className="space-y-2">
          {starters.map((player) => (
            <PlayerRow
              key={player.externalPlayerId}
              player={player}
              expanded={expanded === player.externalPlayerId}
              onToggle={() =>
                setExpanded((current) =>
                  current === player.externalPlayerId ? null : player.externalPlayerId,
                )
              }
            />
          ))}
        </ul>
        {starters.length === 0 && <p className="py-4 text-xs text-muted">No starters.</p>}
      </div>
      <div className="matchup-group matchup-bench">
        <h3 className="gameday-section-label">Bench (non-scoring)</h3>
        <ul className="space-y-2">
          {bench.map((player) => (
            <PlayerRow
              key={player.externalPlayerId}
              player={player}
              expanded={expanded === player.externalPlayerId}
              onToggle={() =>
                setExpanded((current) =>
                  current === player.externalPlayerId ? null : player.externalPlayerId,
                )
              }
            />
          ))}
        </ul>
        {bench.length === 0 && <p className="py-4 text-xs text-muted">No bench players.</p>}
      </div>
    </section>
  );
}

export default function MatchupDetailPage() {
  const { id, matchupId } = useParams<{ id: string; matchupId: string }>();
  return <MatchupDetailView key={JSON.stringify([id, matchupId])} leagueId={id} matchupId={matchupId} />;
}

function MatchupDetailView({ leagueId, matchupId }: { leagueId: string; matchupId: string }) {
  const { scores, snapshotStale, forbidden, scoreAgeMs } = useLiveScores(leagueId, matchupId);
  const [detail, setDetail] = useState<MatchupDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const liveScore = scores.find((score) => score.matchupId === matchupId);
  const scoreVersion = liveScore?.updatedAt;
  useEffect(() => {
    if (forbidden) return;
    const controller = new AbortController();
    async function loadDetail() {
      try {
        const response = await fetch(`/api/leagues/${leagueId}/matchups/${matchupId}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const payload = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) setDetail(null);
        if (!response.ok) throw new Error(payload.error || "Unable to load matchup");
        setDetail(payload);
        setError("");
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load matchup");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadDetail();
    return () => controller.abort();
  }, [leagueId, matchupId, scoreVersion, forbidden]);

  if (loading && !forbidden) {
    return <div className="flex min-h-screen items-center justify-center">Loading...</div>;
  }

  if (forbidden || !detail) {
    return (
      <div className="min-h-screen w-full font-sans">
        <main className="mx-auto max-w-3xl px-4 py-12 text-center">
          <h1 className="mb-4 text-2xl font-bold">{forbidden ? "Access Denied" : "Unable to Load Matchup"}</h1>
          <p className="mb-4 text-gray-600 dark:text-gray-400">
            {forbidden ? "You are not a member of this league." : error || "The matchup could not be found."}
          </p>
          <Link href={`/leagues/${leagueId}/overview`} className="text-orange-600 hover:text-orange-500">
            Return to league
          </Link>
        </main>
      </div>
    );
  }

  const score = liveScore ?? detail.matchup;
  const badge = scoreStatus(score, scoreVersion ? scoreAgeMs(scoreVersion) : 0, snapshotStale || !liveScore);
  return (
    <div className="min-h-screen w-full font-sans">
      <main className="gameday-page mx-auto max-w-6xl px-4 py-8">
        <Link
          href={`/leagues/${leagueId}/overview`}
          className="mb-4 inline-block text-sm text-orange-600 hover:text-orange-500"
        >
          &larr; Back to league
        </Link>
        <div className="gameday-heading">
          <div>
            <p className="ui-eyebrow mb-2">
              {detail.matchup.isPlayoff ? "Playoff" : "Week"} {detail.matchup.week} &bull; Season{" "}
              {detail.matchup.season}
            </p>
            <h1 className="break-words text-2xl font-bold sm:text-3xl">
              {detail.away.teamName} at {detail.home.teamName}
            </h1>
          </div>
          <ScoreStatusBadge {...badge} />
        </div>
        {error && <p className="mb-4 text-sm text-amber-700 dark:text-amber-300">Unable to refresh the lineup breakdown.</p>}
        <p className="mb-4 text-sm text-muted">Starters score. Bench doesn’t. Tap a player to inspect scoring events.</p>
        <div className="matchup-comparison">
          <TeamColumn side={detail.home} score={score.homeScore} />
          <TeamColumn side={detail.away} score={score.awayScore} />
        </div>
      </main>
    </div>
  );
}
