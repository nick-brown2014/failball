"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useState } from "react";
import Navigation from "@/components/Navigation";
import { InjuryPill } from "@/components/players/WeeklyCues";

interface Player {
  externalPlayerId: string;
  fullName: string;
  position: string;
  nflTeam: string | null;
  injuryStatus: string | null;
}

interface HistoryWeek {
  week: number;
  isFinal: boolean;
  nflTeam: string | null;
  position: string | null;
  [field: string]: number | string | boolean | null;
}

interface HistorySeason {
  season: number;
  weeks: HistoryWeek[];
  games: number;
  fields: string[];
  totals: Record<string, number>;
  averages: Record<string, number>;
}

interface PlayerHistoryResponse {
  player: Player;
  seasons: HistorySeason[];
  games: number;
  totals: Record<string, number>;
  averages: Record<string, number>;
}

function statLabel(field: string): string {
  const labels: Record<string, string> = {
    qb: "QB",
    rb: "RB",
    pc: "Pass Catcher",
    def: "Defense",
    st: "Special Teams",
  };
  const words = field
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(" ")
    .map((word) => labels[word.toLowerCase()] ?? word);
  return words.join(" ");
}

function statValue(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "number") {
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value).replaceAll("_", " ");
}

export default function PlayerPage() {
  const params = useParams<{ externalPlayerId: string }>();
  const { status } = useSession();
  const [data, setData] = useState<PlayerHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");

  const loadPlayer = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(
        `/api/players/${encodeURIComponent(params.externalPlayerId)}`,
        { cache: "no-store" },
      );
      const payload = await response.json();
      if (!response.ok) {
        setErrorCode(payload.code || "INTERNAL_ERROR");
        throw new Error(payload.error || "Unable to load player");
      }
      setData(payload);
      setError("");
      setErrorCode("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load player");
    } finally {
      setLoading(false);
    }
  }, [params.externalPlayerId]);

  useEffect(() => {
    if (status === "authenticated") void loadPlayer();
    if (status === "unauthenticated") setLoading(false);
  }, [loadPlayer, status]);

  if (status === "loading" || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted">
        Loading player...
      </div>
    );
  }

  if (status === "unauthenticated" || errorCode === "UNAUTHORIZED") {
    return (
      <div className="flex min-h-screen items-center justify-center text-center">
        <div>
          <h1 className="mb-4 text-2xl font-bold">Sign in to view player history</h1>
          <Link href="/auth/signin" className="ui-button ui-button-primary">
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  if (errorCode === "PLAYER_NOT_FOUND") {
    return (
      <div className="min-h-screen w-full font-sans">
        <Navigation />
        <main className="mx-auto max-w-4xl px-4 py-12 text-center">
          <h1 className="mb-3 text-2xl font-bold">Player not found</h1>
          <p className="mb-4 text-muted">
            We could not find that player in the Failball directory.
          </p>
          <Link href="/dashboard" className="font-semibold text-link hover:underline">
            Return to Dashboard
          </Link>
        </main>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen w-full font-sans">
        <Navigation />
        <main className="mx-auto max-w-4xl px-4 py-12 text-center">
          <h1 className="mb-3 text-2xl font-bold">Unable to load player</h1>
          <p className="mb-4 text-muted">
            {error || "Player history could not be loaded."}
          </p>
          <button
            type="button"
            onClick={() => void loadPlayer()}
            className="ui-button ui-button-primary"
          >
            Try again
          </button>
        </main>
      </div>
    );
  }

  const currentSeason = data.seasons[0];

  return (
    <div className="research-page min-h-screen w-full font-sans">
      <Navigation />
      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        <Link
          href="/dashboard"
          className="mb-4 inline-block text-sm font-semibold text-link hover:underline"
        >
          &larr; Back to Dashboard
        </Link>

        <section className="ui-card research-section mb-6 border-t-4 border-t-primary">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="pos-chip">{data.player.position}</span>
                <span className="text-xs font-bold uppercase tracking-wider text-muted">
                  {data.player.nflTeam || "Free Agent"}
                </span>
              </div>
              <h1 className="mt-2 text-3xl font-bold text-ink">
                {data.player.fullName}
              </h1>
            </div>
            <div className="pt-1">
              <InjuryPill status={data.player.injuryStatus} />
            </div>
          </div>
        </section>

        {currentSeason ? (
          <section className="mb-8">
            <p className="ui-eyebrow">Current Snapshot</p>
            <h2 className="mt-0.5 mb-4 text-xl font-bold">
              Season {currentSeason.season} summary
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <SummaryCard label="Games" value={currentSeason.games} />
              {currentSeason.fields.slice(0, 7).map((field) => (
                <SummaryCard
                  key={field}
                  label={statLabel(field)}
                  value={statValue(currentSeason.totals[field])}
                />
              ))}
            </div>
          </section>
        ) : (
          <section className="ui-empty mb-8 text-sm">
            No weekly stats are available for this player yet.
          </section>
        )}

        <div className="space-y-6">
          {data.seasons.map((season) => (
            <section key={season.season} className="ui-card research-section min-w-0">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <p className="ui-eyebrow">Game Log</p>
                  <h2 className="mt-0.5 text-xl font-bold">Season {season.season}</h2>
                  <p className="score text-xs text-muted">
                    {season.games} game{season.games === 1 ? "" : "s"}
                  </p>
                </div>
                <span className="text-xs text-muted">
                  Unofficial weeks are marked live
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-max text-sm">
                  <thead>
                    <tr>
                      <th className="px-2.5 py-2.5 text-left">Week</th>
                      <th className="px-2.5 py-2.5 text-left">Team</th>
                      {season.fields.map((field) => (
                        <th key={field} className="px-2.5 py-2.5 text-right">
                          {statLabel(field)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {season.weeks.map((week) => (
                      <tr key={week.week}>
                        <td className="score px-2.5 py-2.5 font-semibold">
                          {week.week}
                          {!week.isFinal && (
                            <span className="weekly-cue ml-2" data-tone="provisional">
                              Live
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-muted">
                          {week.nflTeam || "—"}
                        </td>
                        {season.fields.map((field) => (
                          <td key={field} className="score px-2.5 py-2.5 text-right">
                            {statValue(week[field])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-line bg-[var(--surface-chalk)] font-bold">
                      <td className="px-2.5 py-2.5" colSpan={2}>
                        Totals
                      </td>
                      {season.fields.map((field) => (
                        <td key={field} className="score px-2.5 py-2.5 text-right">
                          {statValue(season.totals[field])}
                        </td>
                      ))}
                    </tr>
                    <tr className="text-muted">
                      <td className="px-2.5 py-2.5" colSpan={2}>
                        Average
                      </td>
                      {season.fields.map((field) => (
                        <td key={field} className="score px-2.5 py-2.5 text-right">
                          {statValue(season.averages[field])}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="ui-card p-4">
      <p className="ui-eyebrow">{label}</p>
      <p className="score mt-1.5 text-2xl font-bold text-ink">{value}</p>
    </div>
  );
}
