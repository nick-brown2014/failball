"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useState } from "react";
import ScoreStatusBadge from "@/components/ScoreStatusBadge";
import { scoreStatus } from "@/lib/realtime/liveScoreState";
import { useLiveScores } from "@/lib/realtime/useLiveScores";

interface ScheduleMatchup {
  id: string;
  week: number;
  isComplete: boolean;
  isPlayoff: boolean;
  homeScore: number | null;
  awayScore: number | null;
  scoreCorrectedAt: string | null;
  homeTeam: { id: string; name: string };
  awayTeam: { id: string; name: string };
}

interface ScheduleWeek {
  week: number;
  matchups: ScheduleMatchup[];
}

interface ScheduleData {
  season: number;
  regularSeasonWeeks: number;
  playoffTeams: number;
  weeks: ScheduleWeek[];
  standings: Array<{
    teamId: string;
    user: { id: string; name: string | null; email: string };
  }>;
  role: string;
}

interface LeagueData {
  userId: string;
}

function currentWeek(weeks: ScheduleWeek[]): number | null {
  return (
    weeks.find((week) =>
      week.matchups.some((matchup) => !matchup.isComplete),
    )?.week ??
    weeks.at(-1)?.week ??
    null
  );
}

export default function MatchupsPage() {
  const { id } = useParams<{ id: string }>();
  return <Matchups key={id} leagueId={id} />;
}

function Matchups({ leagueId }: { leagueId: string }) {
  const { status } = useSession();
  const [schedule, setSchedule] = useState<ScheduleData | null>(null);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loadErrorCode, setLoadErrorCode] = useState("");
  const { scores, snapshotStale, forbidden, scoreAgeMs } = useLiveScores(
    status === "authenticated" ? leagueId : undefined,
  );

  const loadData = useCallback(async () => {
    try {
      const [scheduleResponse, leagueResponse] = await Promise.all([
        fetch(`/api/leagues/${leagueId}/schedule`, { cache: "no-store" }),
        fetch(`/api/leagues/${leagueId}`, { cache: "no-store" }),
      ]);
      const schedulePayload = await scheduleResponse.json();
      const leaguePayload = await leagueResponse.json();

      if (!scheduleResponse.ok) {
        setLoadErrorCode(schedulePayload.code || "INTERNAL_ERROR");
        throw new Error(schedulePayload.error || "Unable to load matchups");
      }
      if (!leagueResponse.ok) {
        setLoadErrorCode(leaguePayload.code || "INTERNAL_ERROR");
        throw new Error(leaguePayload.error || "Unable to load league");
      }

      const nextSchedule = schedulePayload as ScheduleData;
      setSchedule(nextSchedule);
      setTeamId(
        nextSchedule.standings.find(
          (team) => team.user.id === leaguePayload.userId,
        )?.teamId ?? null,
      );
      setSelectedWeek((current) => {
        if (current !== null && nextSchedule.weeks.some((week) => week.week === current)) {
          return current;
        }
        return currentWeek(nextSchedule.weeks);
      });
      setError("");
      setLoadErrorCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load matchups");
    } finally {
      setLoading(false);
    }
  }, [leagueId]);

  useEffect(() => {
    if (status === "authenticated") {
      void loadData();
    }
  }, [loadData, status]);

  const activeWeek =
    schedule?.weeks.find((week) => week.week === selectedWeek) ?? null;
  const matchups = activeWeek?.matchups ?? [];
  const scoresById = new Map(scores.map((score) => [score.matchupId, score]));

  if (status === "loading" || loading) {
    return <div className="flex min-h-screen items-center justify-center">Loading...</div>;
  }

  if (status === "unauthenticated") {
    return (
      <div className="flex min-h-screen items-center justify-center text-center">
        <div>
          <h1 className="mb-4 text-2xl font-bold">Access Denied</h1>
          <Link href="/auth/signin" className="text-orange-600">Sign in</Link>
        </div>
      </div>
    );
  }

  if (!schedule || forbidden) {
    const notFound = loadErrorCode === "NOT_FOUND";
    const accessDenied = forbidden || loadErrorCode === "FORBIDDEN";
    return (
      <div className="min-h-screen w-full font-sans">
        <main className="mx-auto max-w-4xl px-4 py-12 text-center">
          <h1 className="mb-4 text-2xl font-bold">
            {accessDenied ? "Access Denied" : notFound ? "League Not Found" : "Unable to Load Matchups"}
          </h1>
          <p className="mb-4 text-gray-600 dark:text-gray-400">
            {accessDenied ? "You are not a member of this league." : error || "The matchups could not be loaded."}
          </p>
          <Link href="/dashboard" className="text-orange-600 hover:text-orange-500">
            Return to Dashboard
          </Link>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full font-sans">
      <main className="gameday-page mx-auto max-w-6xl px-4 py-8">
        <div className="gameday-heading">
          <div>
            <Link href={`/leagues/${leagueId}/overview`} className="mb-2 inline-block text-sm text-orange-600 hover:text-orange-500">
              &larr; Back to League
            </Link>
            <p className="ui-eyebrow mb-2">Sunday control room · Season {schedule.season}</p>
            <h1 className="text-3xl font-bold sm:text-4xl">Matchups</h1>
            <p className="mt-2 text-sm text-muted">The weekly scoreboard. Higher score, better disaster.</p>
          </div>
          <div className="flex items-center gap-3">
            {schedule.weeks.length > 0 && (
              <label className="flex items-center gap-2 text-sm">
                Week
                <select
                  value={selectedWeek ?? ""}
                  onChange={(event) => setSelectedWeek(Number(event.target.value))}
                  className="ui-input w-20"
                >
                  {schedule.weeks.map((week) => (
                    <option key={week.week} value={week.week}>{week.week}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>

        {error && (
          <div className="mb-6 rounded border border-red-300 bg-red-50 px-4 py-3 text-red-700">
            {error}
          </div>
        )}

        {schedule.weeks.length === 0 ? (
          <div className="rounded-lg bg-white p-8 text-center shadow-lg dark:bg-gray-800">
            <h2 className="mb-2 text-xl font-semibold">No schedule yet</h2>
            <p className="mb-4 text-gray-600 dark:text-gray-400">
              The commissioner can generate the schedule from the league page.
            </p>
            <Link href={`/leagues/${leagueId}/overview`} className="text-orange-600 hover:text-orange-500">
              Return to league
            </Link>
          </div>
        ) : matchups.length === 0 ? (
          <div className="rounded-lg bg-white p-8 text-center shadow-lg dark:bg-gray-800">
            No matchups are scheduled for week {selectedWeek}.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {matchups.map((matchup) => {
              const live = scoresById.get(matchup.id);
              const score = live ?? matchup;
              const badge = scoreStatus(score, live ? scoreAgeMs(live.updatedAt) : 0, snapshotStale || !live);
              return (
                <Link
                  key={matchup.id}
                  href={`/leagues/${leagueId}/matchups/${matchup.id}`}
                  className="scoreboard-card ui-card block hover:ring-1 hover:ring-link"
                  data-viewer={matchup.homeTeam.id === teamId || matchup.awayTeam.id === teamId}
                >
                  <div className="scoreboard-meta">
                    <ScoreStatusBadge {...badge} />
                    <span>{matchup.isPlayoff ? "Playoff · " : ""}Week {matchup.week}</span>
                  </div>
                  <div className="scoreboard-teams">
                    <TeamSide
                      team={matchup.homeTeam}
                      score={score.homeScore}
                      isViewer={matchup.homeTeam.id === teamId}
                      align="right"
                    />
                    <span className="text-sm font-medium text-gray-400">vs</span>
                    <TeamSide
                      team={matchup.awayTeam}
                      score={score.awayScore}
                      isViewer={matchup.awayTeam.id === teamId}
                      align="left"
                    />
                  </div>
                  <div className="scoreboard-footer"><span>{matchup.homeTeam.id === teamId || matchup.awayTeam.id === teamId ? "Your matchup" : "Head-to-head"}</span><span>View matchup <span aria-hidden="true">↗</span></span></div>
                </Link>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

function TeamSide({
  team,
  score,
  isViewer,
  align,
}: {
  team: { name: string };
  score: number | null;
  isViewer: boolean;
  align: "left" | "right";
}) {
  return (
    <div className={`min-w-0 ${align === "right" ? "text-right" : "text-left"}`}>
      <div className="scoreboard-team-name">
        {team.name}
        {isViewer && <span className="ml-1 text-xs font-semibold text-link">(You)</span>}
      </div>
      <div className="score scoreboard-total">{score === null ? "—" : score.toFixed(2)}</div>
    </div>
  );
}
