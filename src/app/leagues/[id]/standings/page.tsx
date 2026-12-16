"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useState } from "react";
import { PLAYOFF_SPOT_LABELS, type PlayoffSpot } from "@/lib/schedule/standings";
import type { PlayoffBracket } from "@/lib/schedule/playoffs";
import PlayoffBracketView, {
  type PlayoffFormatSettings,
} from "@/components/league/PlayoffBracketView";

interface StandingsRow {
  teamId: string;
  name: string;
  rank: number | null;
  playoffSpot: PlayoffSpot | null;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
  pointsAgainst: number;
  divisionId: string | null;
  isDivisionWinner: boolean;
  user: { id: string; name: string | null; email: string };
}

interface DivisionStandings {
  divisionId: string | null;
  name: string | null;
  teams: StandingsRow[];
}

interface ScheduleData {
  season: number;
  playoffTeams?: number;
  standingsStatus: "NOT_STARTED" | "CURRENT" | "FINAL";
  standings: StandingsRow[];
  divisions: Array<{ id: string; name: string }>;
  divisionStandings: DivisionStandings[];
}

interface LeagueData {
  userId: string;
}

export default function StandingsPage() {
  const params = useParams<{ id: string }>();
  const { status } = useSession();
  const [schedule, setSchedule] = useState<ScheduleData | null>(null);
  const [playoffBracket, setPlayoffBracket] = useState<PlayoffBracket | null>(null);
  const [playoffSettings, setPlayoffSettings] = useState<PlayoffFormatSettings | null>(null);
  const [userId, setUserId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loadErrorCode, setLoadErrorCode] = useState("");

  const loadData = useCallback(async () => {
    try {
      const [scheduleResponse, leagueResponse] = await Promise.all([
        fetch(`/api/leagues/${params.id}/schedule`, { cache: "no-store" }),
        fetch(`/api/leagues/${params.id}`, { cache: "no-store" }),
      ]);
      const schedulePayload = await scheduleResponse.json();
      const leaguePayload = await leagueResponse.json();

      if (!scheduleResponse.ok) {
        setLoadErrorCode(schedulePayload.code || "INTERNAL_ERROR");
        throw new Error(schedulePayload.error || "Unable to load standings");
      }
      if (!leagueResponse.ok) {
        setLoadErrorCode(leaguePayload.code || "INTERNAL_ERROR");
        throw new Error(leaguePayload.error || "Unable to load league");
      }

      setSchedule(schedulePayload);
      setUserId((leaguePayload as LeagueData).userId);

      fetch(`/api/leagues/${params.id}/playoffs`, { cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) return;
          const data = await response.json();
          setPlayoffBracket(data.bracket ?? null);
          setPlayoffSettings(data.settings ?? null);
        })
        .catch(() => {});
      setError("");
      setLoadErrorCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load standings");
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    if (status === "authenticated") {
      void loadData();
    }
  }, [loadData, status]);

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

  if (!schedule) {
    const notFound = loadErrorCode === "NOT_FOUND";
    const forbidden = loadErrorCode === "FORBIDDEN";
    return (
      <div className="min-h-screen w-full font-sans">
        <main className="mx-auto max-w-4xl px-4 py-12 text-center">
          <h1 className="mb-4 text-2xl font-bold">
            {notFound ? "League Not Found" : forbidden ? "Access Denied" : "Unable to Load Standings"}
          </h1>
          <p className="mb-4 text-gray-600 dark:text-gray-400">
            {error || "The standings could not be loaded."}
          </p>
          <Link href="/dashboard" className="text-orange-600 hover:text-orange-500">
            Return to Dashboard
          </Link>
        </main>
      </div>
    );
  }

  const hasDivisions = (schedule.divisions?.length ?? 0) > 0;

  return (
    <div className="min-h-screen w-full font-sans">
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Link href={`/leagues/${params.id}/overview`} className="mb-2 inline-block text-sm text-orange-600 hover:text-orange-500">
          &larr; Back to League
        </Link>
        <h1 className="text-3xl font-bold">Standings</h1>
        <p className="mb-8 text-gray-600 dark:text-gray-400">
          Season {schedule.season} · {schedule.standingsStatus === "FINAL" ? "Final regular-season standings" :
            schedule.standingsStatus === "CURRENT" ? "Current regular-season standings" :
            "Rankings begin after the first completed matchup"}
        </p>

        {error && (
          <div className="mb-6 rounded border border-red-300 bg-red-50 px-4 py-3 text-red-700">
            {error}
          </div>
        )}
        {hasDivisions ? (
          <div className="space-y-6">
            {schedule.divisionStandings.map((group) => (
              <section key={group.divisionId ?? "unassigned"}>
                <h2 className="mb-2 text-xl font-semibold">
                  {group.name ?? "No Division"}
                </h2>
                <StandingsGroup
                  leagueId={params.id}
                  teams={group.teams}
                  userId={userId}
                  label={`${group.name ?? "No Division"} standings`}
                  showDivisionWinner
                />
              </section>
            ))}
            <section>
              <h2 className="mb-2 text-xl font-semibold">Overall</h2>
              <StandingsGroup
                leagueId={params.id}
                teams={schedule.standings}
                userId={userId}
                label="Overall standings"
                showDivisionWinner
              />
            </section>
          </div>
        ) : (
          <StandingsGroup
            leagueId={params.id}
            teams={schedule.standings}
            userId={userId}
          />
        )}
        {playoffBracket && (
          <section className="mt-6 rounded-lg bg-white p-6 shadow-lg dark:bg-gray-800">
            <h2 className="mb-4 text-xl font-semibold">Playoffs</h2>
            <PlayoffBracketView
              leagueId={params.id}
              bracket={playoffBracket}
              settings={playoffSettings}
            />
          </section>
        )}
      </main>
    </div>
  );
}

function StandingsGroup({
  leagueId,
  teams,
  userId,
  label = "Standings",
  showDivisionWinner = false,
}: {
  leagueId: string;
  teams: StandingsRow[];
  userId: string;
  label?: string;
  showDivisionWinner?: boolean;
}) {
  return (
    <>
      <ul aria-label={label} className="space-y-3 md:hidden">
        {teams.map((team) => {
          const isViewer = team.user.id === userId;
          return (
            <li key={team.teamId} className={`rounded-lg p-4 shadow-sm ${isViewer ? "bg-orange-50 dark:bg-orange-900/20" : "bg-white dark:bg-gray-800"}`}>
              <div className="flex items-start gap-3">
                {team.rank !== null && <span className="font-semibold">#{team.rank}</span>}
                <div className="min-w-0 flex-1 break-words">
                  <Link href={`/leagues/${leagueId}/teams/${team.teamId}`} className="font-semibold text-orange-600 hover:text-orange-500">
                    {team.name}
                  </Link>
                  {isViewer && <span className="ml-2 text-xs text-orange-600">(You)</span>}
                  {showDivisionWinner && team.isDivisionWinner && <DivisionLeaderBadge />}
                  {team.playoffSpot && <p className="text-xs font-medium text-orange-600">{PLAYOFF_SPOT_LABELS[team.playoffSpot]}</p>}
                  <p className="text-sm text-gray-600 dark:text-gray-400">{team.user.name || team.user.email}</p>
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 border-t pt-3 text-sm dark:border-gray-700">
                <div><dt className="text-xs text-gray-500 dark:text-gray-400">W–L–T</dt><dd>{team.wins}–{team.losses}–{team.ties}</dd></div>
                <div><dt className="text-xs text-gray-500 dark:text-gray-400">PF</dt><dd>{Number(team.pointsFor).toFixed(1)}</dd></div>
                <div><dt className="text-xs text-gray-500 dark:text-gray-400">PA</dt><dd>{Number(team.pointsAgainst).toFixed(1)}</dd></div>
              </dl>
            </li>
          );
        })}
      </ul>
      <div className="hidden overflow-x-auto rounded-lg bg-white p-6 shadow-lg dark:bg-gray-800 md:block">
        <table aria-label={label} className="w-full text-sm">
          <thead>
            <tr className="border-b dark:border-gray-700">
              <th className="px-2 py-3 text-left">Rank</th>
              <th className="px-2 py-3 text-left">Team</th>
              <th className="px-2 py-3 text-left">Owner</th>
              <th className="px-2 py-3 text-center">W</th>
              <th className="px-2 py-3 text-center">L</th>
              <th className="px-2 py-3 text-center">T</th>
              <th className="px-2 py-3 text-right">PF</th>
              <th className="px-2 py-3 text-right">PA</th>
              <th className="px-2 py-3 text-right">Roster</th>
            </tr>
          </thead>
          <tbody>
            {teams.map((team) => {
              const isViewer = team.user.id === userId;
              return (
                <tr
                  key={team.teamId}
                  className={`border-b dark:border-gray-700 ${isViewer ? "bg-orange-50 dark:bg-orange-900/20" : ""}`}
                >
                  <td className="px-2 py-3 font-medium">{team.rank ?? "—"}</td>
                  <td className="px-2 py-3 font-medium">
                    {team.name}
                    {isViewer && <span className="ml-2 text-xs text-orange-600">(You)</span>}
                    {showDivisionWinner && team.isDivisionWinner && <DivisionLeaderBadge />}
                    {team.playoffSpot && <p className="text-xs font-medium text-orange-600">{PLAYOFF_SPOT_LABELS[team.playoffSpot]}</p>}
                  </td>
                  <td className="px-2 py-3 text-gray-600 dark:text-gray-400">
                    {team.user.name || team.user.email}
                  </td>
                  <td className="px-2 py-3 text-center font-medium text-green-600">{team.wins}</td>
                  <td className="px-2 py-3 text-center font-medium text-red-600">{team.losses}</td>
                  <td className="px-2 py-3 text-center text-gray-500">{team.ties}</td>
                  <td className="px-2 py-3 text-right">{Number(team.pointsFor).toFixed(1)}</td>
                  <td className="px-2 py-3 text-right text-gray-500">{Number(team.pointsAgainst).toFixed(1)}</td>
                  <td className="px-2 py-3 text-right">
                    <Link href={`/leagues/${leagueId}/teams/${team.teamId}`} className="text-orange-600 hover:text-orange-500">
                      View
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function DivisionLeaderBadge() {
  return (
    <span
      title="Division leader"
      className="ml-2 rounded bg-green-100 px-1.5 py-0.5 text-xs font-semibold text-green-700 dark:bg-green-900/40 dark:text-green-300"
    >
      DIV
    </span>
  );
}
