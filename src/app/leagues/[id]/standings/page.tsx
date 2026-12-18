"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useState } from "react";
import type { PlayoffSpot } from "@/lib/schedule/standings";
import type { PlayoffBracket } from "@/lib/schedule/playoffs";
import PlayoffSpotBadge from "@/components/league/PlayoffSpotBadge";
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

  if (status === "loading" || (status === "authenticated" && loading)) {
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
      <main className="mx-auto max-w-6xl px-4 py-5 sm:py-8">
        <Link href={`/leagues/${params.id}/overview`} className="ui-button ui-button-ghost mb-2 -ml-4">
          &larr; Back to League
        </Link>
        <header className="ui-card mb-5 border-l-4 border-l-primary p-4 sm:p-6">
          <p className="ui-eyebrow tabular-nums">Season {schedule.season} / League table</p>
          <h1 className="mt-1 text-3xl font-extrabold sm:text-4xl">Standings</h1>
          <p className="mt-2 text-sm text-muted">
            {schedule.standingsStatus === "FINAL" ? "Final regular-season standings" :
              schedule.standingsStatus === "CURRENT" ? "Current regular-season standings" :
              "Rankings begin after the first completed matchup"}
          </p>
        </header>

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
          <section className="ui-card mt-6 p-4 sm:p-6">
            <p className="ui-eyebrow">Postseason / Bracket</p>
            <h2 className="mb-3 text-2xl font-bold">Playoffs</h2>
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
      <ul aria-label={label} className="ui-card divide-y divide-line md:hidden">
        {teams.map((team) => {
          const isViewer = team.user.id === userId;
          return (
            <li key={team.teamId} className={`px-3 py-3 first:rounded-t-[var(--radius-card)] last:rounded-b-[var(--radius-card)] ${isViewer ? "bg-orange-50" : ""}`}>
              <div className="flex items-start gap-2">
                {team.rank !== null && <span className="w-8 shrink-0 text-sm font-bold tabular-nums text-muted">#{team.rank}</span>}
                <div className="min-w-0 flex-1 break-words">
                  <Link href={`/leagues/${leagueId}/teams/${team.teamId}`} className="font-semibold text-orange-600 hover:text-orange-500">
                    {team.name}
                  </Link>
                  {isViewer && <span className="ml-2 text-xs text-orange-600">(You)</span>}
                  {showDivisionWinner && team.isDivisionWinner && <DivisionLeaderBadge />}
                  <p className="text-xs text-muted">{team.user.name || team.user.email}</p>
                  {team.playoffSpot && <div className="mt-1"><PlayoffSpotBadge spot={team.playoffSpot} /></div>}
                </div>
              </div>
              <dl className="mt-2 grid grid-cols-3 gap-2 rounded bg-surface px-2 py-1.5 text-sm font-semibold tabular-nums">
                <div><dt className="text-xs text-gray-500 dark:text-gray-400">W–L–T</dt><dd>{team.wins}–{team.losses}–{team.ties}</dd></div>
                <div><dt className="text-xs text-gray-500 dark:text-gray-400">PF</dt><dd>{Number(team.pointsFor).toFixed(1)}</dd></div>
                <div><dt className="text-xs text-gray-500 dark:text-gray-400">PA</dt><dd>{Number(team.pointsAgainst).toFixed(1)}</dd></div>
              </dl>
            </li>
          );
        })}
      </ul>
      <div className="ui-card hidden md:block">
        <table aria-label={label} className="w-full table-fixed text-sm [&_th]:break-words [&_td]:break-words">
          <thead>
            <tr className="border-b dark:border-gray-700">
              <th scope="col" className="w-16 rounded-tl-[var(--radius-card)] px-3 py-3 text-left">Rank</th>
              <th scope="col" className="w-[28%] px-2 py-3 text-left">Team</th>
              <th scope="col" className="px-2 py-3 text-left">Owner</th>
              <th scope="col" className="w-[5%] px-1 py-3 text-center">W</th>
              <th scope="col" className="w-[5%] px-1 py-3 text-center">L</th>
              <th scope="col" className="w-[5%] px-1 py-3 text-center">T</th>
              <th scope="col" className="w-[10%] px-2 py-3 text-right">PF</th>
              <th scope="col" className="w-[10%] px-2 py-3 text-right">PA</th>
              <th scope="col" className="w-20 rounded-tr-[var(--radius-card)] px-3 py-3 text-right">Roster</th>
            </tr>
          </thead>
          <tbody>
            {teams.map((team) => {
              const isViewer = team.user.id === userId;
              return (
                <tr
                  key={team.teamId}
                  className={isViewer ? "bg-orange-50" : ""}
                >
                  <td className="px-3 py-2 font-bold text-muted">{team.rank ?? "—"}</td>
                  <td className="px-2 py-3 font-medium">
                    {team.name}
                    {isViewer && <span className="ml-2 text-xs text-orange-600">(You)</span>}
                    {showDivisionWinner && team.isDivisionWinner && <DivisionLeaderBadge />}
                    {team.playoffSpot && <div className="mt-1"><PlayoffSpotBadge spot={team.playoffSpot} /></div>}
                  </td>
                  <td className="px-2 py-3 text-gray-600 dark:text-gray-400">
                    {team.user.name || team.user.email}
                  </td>
                  <td className="px-1 py-2 text-center font-semibold text-turf">{team.wins}</td>
                  <td className="px-1 py-2 text-center font-semibold text-crimson">{team.losses}</td>
                  <td className="px-1 py-2 text-center text-muted">{team.ties}</td>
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
      className="ui-badge ml-2"
      data-tone="final"
    >
      DIV
    </span>
  );
}
