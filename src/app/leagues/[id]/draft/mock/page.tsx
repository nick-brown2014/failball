"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import WatchlistButton from "@/components/players/WatchlistButton";
import WatchlistCompareDrawer from "@/components/players/WatchlistCompareDrawer";
import {
  InjuryPill,
  KickoffByeBadge,
  ProjectionBadge,
} from "@/components/players/WeeklyCues";
import {
  autopickUserMockTurn,
  buildMockDraftRecap,
  createMockDraft,
  getTeamOnClock,
  makeMockDraftPick,
  simRemainingMockDraft,
  type MockDraftPlayer,
  type MockDraftState,
} from "@/lib/draft/mock";
import type { DraftSettings } from "@/lib/draft/service";
import { useWatchlist } from "@/lib/watchlist/useWatchlist";

interface MockDraftPoolResponse {
  league: { id: string; name: string; season: number; maxTeams: number };
  week: number;
  userTeamName: string;
  settings: DraftSettings;
  players: MockDraftPlayer[];
  error?: string;
}

const POSITIONS = ["ALL", "QB", "RB", "WR", "TE", "ST", "DEF"];

export default function MockDraftPage() {
  const { id: leagueId } = useParams<{ id: string }>();
  const [poolData, setPoolData] = useState<MockDraftPoolResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [draftType, setDraftType] = useState<"SNAKE" | "LINEAR">("SNAKE");
  const [teamCount, setTeamCount] = useState(8);
  const [totalRounds, setTotalRounds] = useState(6);
  const [userSeat, setUserSeat] = useState(1);

  const [state, setState] = useState<MockDraftState | null>(null);
  const [position, setPosition] = useState("ALL");
  const [query, setQuery] = useState("");
  const [watchlistOnly, setWatchlistOnly] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);

  const watchlist = useWatchlist(leagueId);

  const loadPool = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/leagues/${leagueId}/mock-draft`, {
        cache: "no-store",
      });
      const payload = (await response.json()) as MockDraftPoolResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Unable to load mock draft pool");
      }
      setPoolData(payload);
      const defaultTeams = Math.min(12, Math.max(2, payload.league.maxTeams || 8));
      const maxFeasibleRounds = Math.max(
        1,
        Math.min(payload.settings.rosterSize || 15, Math.floor(payload.players.length / defaultTeams) || 1),
      );
      setTeamCount(defaultTeams);
      setTotalRounds(Math.min(6, maxFeasibleRounds));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load mock draft");
    } finally {
      setLoading(false);
    }
  }, [leagueId]);

  useEffect(() => {
    void loadPool();
  }, [loadPool]);

  const startMockDraft = (seatOverride?: number) => {
    if (!poolData) return;
    const seat = seatOverride ?? userSeat;
    const nextState = createMockDraft(
      {
        draftType,
        teamCount,
        totalRounds,
        userSeat: seat,
        userTeamName: poolData.userTeamName,
        settings: poolData.settings,
      },
      poolData.players,
    );
    setState(nextState);
  };

  const draftedSet = useMemo(
    () => new Set(state?.draftedIds ?? []),
    [state?.draftedIds],
  );

  const availablePlayers = useMemo(() => {
    if (!poolData) return [];
    const needle = query.trim().toLowerCase();
    return poolData.players.filter((player) => {
      if (draftedSet.has(player.externalPlayerId)) return false;
      if (position !== "ALL" && player.position !== position) return false;
      if (watchlistOnly && !watchlist.isWatched(player.externalPlayerId)) return false;
      if (needle && !player.fullName.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [poolData, draftedSet, position, watchlistOnly, watchlist, query]);

  const onClock = state ? getTeamOnClock(state) : null;
  const userTeam = state?.teams.find((team) => team.isUser) ?? null;
  const recap = useMemo(() => {
    if (!state || !poolData || state.status !== "COMPLETED") return null;
    return buildMockDraftRecap(state, poolData.players);
  }, [state, poolData]);

  const toggleQueue = (externalPlayerId: string) => {
    setState((current) => {
      if (!current) return current;
      const exists = current.queue.includes(externalPlayerId);
      return {
        ...current,
        queue: exists
          ? current.queue.filter((id) => id !== externalPlayerId)
          : [...current.queue, externalPlayerId],
      };
    });
  };

  const handleUserPick = (externalPlayerId: string) => {
    if (!state || !poolData) return;
    setState(makeMockDraftPick(state, poolData.players, externalPlayerId));
  };

  const handleAutopick = () => {
    if (!state || !poolData) return;
    setState(autopickUserMockTurn(state, poolData.players));
  };

  const handleSimRemaining = () => {
    if (!state || !poolData) return;
    setState(simRemainingMockDraft(state, poolData.players));
  };

  const playerById = useMemo(
    () => new Map((poolData?.players ?? []).map((p) => [p.externalPlayerId, p])),
    [poolData],
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 text-sm text-gray-500">
        Loading mock draft pool...
      </div>
    );
  }

  if (error || !poolData) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10">
        <div className="rounded border border-red-300 bg-red-50 p-4 text-red-700">
          {error || "Unable to load mock draft"}
        </div>
      </div>
    );
  }

  const maxRoundsForPool = Math.max(
    1,
    Math.min(
      poolData.settings.rosterSize || 15,
      Math.floor(poolData.players.length / Math.max(2, teamCount)) || 1,
    ),
  );

  return (
    <div className="min-h-screen font-sans">
      <main className="mx-auto max-w-7xl px-4 py-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link
              href={`/leagues/${leagueId}/draft`}
              className="text-sm text-orange-600 hover:text-orange-500"
            >
              &larr; Back to live draft room
            </Link>
            <h1 className="mt-1 text-3xl font-bold">Solo Mock Draft</h1>
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
              Practice against ranked Failball bots using {poolData.league.name}&apos;s scoring rules.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-800 dark:bg-blue-900/40 dark:text-blue-200">
              Practice mode · Zero league writes
            </span>
            <button
              type="button"
              onClick={() => setCompareOpen(true)}
              className="rounded border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-600 dark:bg-amber-900/30 dark:text-amber-300"
            >
              Compare Watchlist ({watchlist.entries.length})
            </button>
          </div>
        </div>

        {/* Setup / Reset Controls */}
        <section className="mt-6 rounded-lg bg-white p-5 shadow-lg dark:bg-gray-800">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <label className="text-sm">
              <span className="block font-medium text-gray-700 dark:text-gray-300">
                Draft type
              </span>
              <select
                value={draftType}
                onChange={(event) =>
                  setDraftType(event.target.value as "SNAKE" | "LINEAR")
                }
                className="mt-1 w-full rounded border border-gray-300 px-3 py-2 dark:border-gray-600 dark:bg-gray-700"
              >
                <option value="SNAKE">Snake</option>
                <option value="LINEAR">Linear</option>
              </select>
            </label>

            <label className="text-sm">
              <span className="block font-medium text-gray-700 dark:text-gray-300">
                Teams
              </span>
              <select
                value={teamCount}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setTeamCount(next);
                  setUserSeat((seat) => Math.min(seat, next));
                  const nextMaxRounds = Math.max(
                    1,
                    Math.min(
                      poolData.settings.rosterSize || 15,
                      Math.floor(poolData.players.length / next) || 1,
                    ),
                  );
                  setTotalRounds((r) => Math.min(r, nextMaxRounds));
                }}
                className="mt-1 w-full rounded border border-gray-300 px-3 py-2 dark:border-gray-600 dark:bg-gray-700"
              >
                {[2, 4, 6, 8, 10, 12]
                  .filter((n) => n <= poolData.players.length)
                  .map((count) => (
                    <option key={count} value={count}>
                      {count} teams
                    </option>
                  ))}
              </select>
            </label>

            <label className="text-sm">
              <span className="block font-medium text-gray-700 dark:text-gray-300">
                Rounds
              </span>
              <select
                value={totalRounds}
                onChange={(event) => setTotalRounds(Number(event.target.value))}
                className="mt-1 w-full rounded border border-gray-300 px-3 py-2 dark:border-gray-600 dark:bg-gray-700"
              >
                {Array.from(
                  new Set([1, 2, 4, 6, 10, 15, maxRoundsForPool]),
                )
                  .filter((r) => r >= 1 && r <= maxRoundsForPool)
                  .sort((a, b) => a - b)
                  .map((rounds) => (
                    <option key={rounds} value={rounds}>
                      {rounds} {rounds === 1 ? "round" : "rounds"}
                    </option>
                  ))}
              </select>
            </label>

            <label className="text-sm">
              <span className="block font-medium text-gray-700 dark:text-gray-300">
                Your draft slot
              </span>
              <select
                value={userSeat}
                onChange={(event) => setUserSeat(Number(event.target.value))}
                className="mt-1 w-full rounded border border-gray-300 px-3 py-2 dark:border-gray-600 dark:bg-gray-700"
              >
                {Array.from({ length: teamCount }, (_, i) => i + 1).map((seat) => (
                  <option key={seat} value={seat}>
                    Pick #{seat}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={() => startMockDraft()}
                className="w-full rounded bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
              >
                {state ? "Restart Mock Draft" : "Start Mock Draft"}
              </button>
            </div>
          </div>
        </section>

        {/* Completed Recap */}
        {state?.status === "COMPLETED" && recap && (
          <section className="mt-6 space-y-6">
            <div className="rounded-lg border border-green-200 bg-green-50 p-6 dark:border-green-800 dark:bg-green-900/20">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold">Mock Draft Recap</h2>
                  <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">
                    {recap.totalPicks} picks completed · Practice only (real league tables untouched).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => startMockDraft()}
                  className="rounded bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
                >
                  Run Another Mock Draft
                </button>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded bg-white p-4 shadow-sm dark:bg-gray-800">
                  <p className="text-xs uppercase text-gray-500">Projected Season</p>
                  <p className="mt-1 text-2xl font-bold text-orange-600">
                    {recap.userTeam.projectedSeasonTotal.toFixed(2)} pts
                  </p>
                </div>
                <div className="rounded bg-white p-4 shadow-sm dark:bg-gray-800">
                  <p className="text-xs uppercase text-gray-500">Projected Weekly Avg</p>
                  <p className="mt-1 text-2xl font-bold">
                    {recap.userTeam.projectedWeeklyAvg.toFixed(2)} pts
                  </p>
                </div>
                <div className="rounded bg-white p-4 shadow-sm dark:bg-gray-800">
                  <p className="text-xs uppercase text-gray-500">Rank vs Bots</p>
                  <p className="mt-1 text-2xl font-bold">
                    #{recap.userRankAmongTeams} of {state.config.teamCount}
                  </p>
                </div>
                <div className="rounded bg-white p-4 shadow-sm dark:bg-gray-800">
                  <p className="text-xs uppercase text-gray-500">Roster Split</p>
                  <p className="mt-1 text-2xl font-bold">
                    {recap.userTeam.startersCount} S · {recap.userTeam.benchCount} BN
                  </p>
                </div>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-lg bg-white p-5 shadow-lg dark:bg-gray-800">
                <h3 className="text-lg font-semibold">Your Drafted Roster</h3>
                <div className="mt-3 space-y-2">
                  {[...recap.userStarters, ...recap.userBench].map((entry) => (
                    <div
                      key={entry.externalPlayerId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-gray-200 px-3 py-2 text-sm dark:border-gray-700"
                    >
                      <div>
                        <span className="mr-2 rounded bg-gray-100 px-1.5 py-0.5 text-xs font-semibold dark:bg-gray-700">
                          {entry.slotType === "STARTER" ? entry.position : "BN"}
                        </span>
                        <span className="font-medium">{entry.player.fullName}</span>
                        <span className="ml-2 text-xs text-gray-500">
                          {entry.player.nflTeam || "FA"} · Rd {entry.round} (#{entry.pickNumber})
                        </span>
                      </div>
                      <span className="font-semibold text-orange-600">
                        {entry.player.projectedTotalPoints != null
                          ? `${entry.player.projectedTotalPoints.toFixed(1)} proj`
                          : "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg bg-white p-5 shadow-lg dark:bg-gray-800">
                <h3 className="text-lg font-semibold">Projected Team Standings</h3>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-gray-200 text-xs uppercase text-gray-500 dark:border-gray-700">
                      <tr>
                        <th className="py-2 pr-3">Rank</th>
                        <th className="py-2 pr-3">Team</th>
                        <th className="py-2 pr-3">Picks</th>
                        <th className="py-2 text-right">Proj Season</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recap.teamStandings.map((team, idx) => (
                        <tr
                          key={team.teamId}
                          className={`border-b border-gray-100 dark:border-gray-700 ${
                            team.isUser ? "bg-orange-50/60 font-semibold dark:bg-orange-900/20" : ""
                          }`}
                        >
                          <td className="py-2 pr-3">#{idx + 1}</td>
                          <td className="py-2 pr-3">
                            {team.teamName} (Slot {team.seat})
                          </td>
                          <td className="py-2 pr-3">{team.picksCount}</td>
                          <td className="py-2 text-right text-orange-600">
                            {team.projectedSeasonTotal.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-white p-5 shadow-lg dark:bg-gray-800">
              <h3 className="text-lg font-semibold">Full Mock Draft Board</h3>
              <div className="mt-3 max-h-96 overflow-y-auto">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-gray-50 text-xs uppercase text-gray-500 dark:bg-gray-700">
                    <tr>
                      <th className="px-3 py-2">Pick</th>
                      <th className="px-3 py-2">Team</th>
                      <th className="px-3 py-2">Player</th>
                      <th className="px-3 py-2">Pos</th>
                      <th className="px-3 py-2 text-right">Proj</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.picks.map((pick) => (
                      <tr
                        key={pick.pickNumber}
                        className={`border-t border-gray-100 dark:border-gray-700 ${
                          pick.isUser ? "bg-orange-50/50 dark:bg-orange-900/15" : ""
                        }`}
                      >
                        <td className="px-3 py-2 text-xs text-gray-500">
                          Rd {pick.round}.{pick.pickInRound} (#{pick.pickNumber})
                        </td>
                        <td className="px-3 py-2 font-medium">{pick.teamName}</td>
                        <td className="px-3 py-2">{pick.player.fullName}</td>
                        <td className="px-3 py-2 text-gray-500">{pick.player.position}</td>
                        <td className="px-3 py-2 text-right">
                          {pick.player.projectedTotalPoints != null
                            ? pick.player.projectedTotalPoints.toFixed(1)
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* Active Mock Draft Room */}
        {state?.status === "IN_PROGRESS" && (
          <div className="mt-6 space-y-6">
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-slate-900 p-4 text-white">
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-300">
                  Round {state.currentRound} of {state.config.totalRounds} · Pick #{state.currentPick}
                </p>
                <p className="mt-0.5 text-lg font-bold">
                  On the clock: {onClock?.name ?? "Your Team"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleAutopick}
                  className="rounded bg-slate-700 px-3 py-2 text-sm font-medium hover:bg-slate-600"
                >
                  Autopick for me
                </button>
                <button
                  type="button"
                  onClick={handleSimRemaining}
                  className="rounded bg-orange-600 px-3 py-2 text-sm font-semibold hover:bg-orange-700"
                >
                  Sim remaining picks
                </button>
              </div>
            </section>

            <div className="grid gap-6 lg:grid-cols-3">
              {/* Player Pool */}
              <section className="rounded-lg bg-white p-5 shadow-lg dark:bg-gray-800 lg:col-span-2">
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search available players..."
                    className="min-w-48 flex-1 rounded border border-gray-300 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700"
                  />
                  <button
                    type="button"
                    aria-pressed={watchlistOnly}
                    onClick={() => setWatchlistOnly((value) => !value)}
                    className={`rounded border px-3 py-2 text-xs font-semibold ${
                      watchlistOnly
                        ? "border-amber-500 bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
                        : "border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200"
                    }`}
                  >
                    ★ Watchlist only ({watchlist.watchedIds.size})
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {POSITIONS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setPosition(item)}
                      className={`rounded px-2.5 py-1 text-xs font-medium ${
                        position === item
                          ? "bg-orange-600 text-white"
                          : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-200"
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>

                <ul className="mt-4 divide-y divide-gray-100 dark:divide-gray-700">
                  {availablePlayers.slice(0, 40).map((player) => {
                    const queued = state.queue.includes(player.externalPlayerId);
                    return (
                      <li
                        key={player.externalPlayerId}
                        className="flex flex-wrap items-start justify-between gap-3 py-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-gray-400">
                              #{player.rank}
                            </span>
                            <span className="font-semibold">{player.fullName}</span>
                            <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium dark:bg-gray-700">
                              {player.position}
                            </span>
                            <span className="text-xs text-gray-500">
                              {player.nflTeam || "FA"}
                            </span>
                            <InjuryPill status={player.injuryStatus} />
                            <KickoffByeBadge cue={player.cue} />
                          </div>
                          <div className="mt-1">
                            <ProjectionBadge projection={player.projection} />
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <WatchlistButton
                            compact
                            watched={watchlist.isWatched(player.externalPlayerId)}
                            busy={watchlist.busyId === player.externalPlayerId}
                            playerName={player.fullName}
                            onToggle={() =>
                              void watchlist.toggleWatchlist(player.externalPlayerId)
                            }
                          />
                          <button
                            type="button"
                            onClick={() => toggleQueue(player.externalPlayerId)}
                            className={`rounded border px-2.5 py-1 text-xs font-medium ${
                              queued
                                ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-200"
                                : "border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200"
                            }`}
                          >
                            {queued ? "Queued" : "Queue"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUserPick(player.externalPlayerId)}
                            className="rounded bg-orange-600 px-3 py-1 text-xs font-semibold text-white hover:bg-orange-700"
                          >
                            Draft
                          </button>
                        </div>
                      </li>
                    );
                  })}
                  {availablePlayers.length === 0 && (
                    <li className="py-8 text-center text-sm text-gray-500">
                      No available players match the current filter.
                    </li>
                  )}
                </ul>
              </section>

              {/* Sidebar: Queue, My Roster, Recent Picks */}
              <div className="space-y-6">
                <section className="rounded-lg bg-white p-5 shadow-lg dark:bg-gray-800">
                  <h2 className="text-base font-semibold">
                    Your Queue ({state.queue.length})
                  </h2>
                  {state.queue.length === 0 ? (
                    <p className="mt-2 text-xs text-gray-500">
                      Queue players to guide Autopick and Sim Remaining.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-1.5 text-sm">
                      {state.queue.map((id, idx) => {
                        const player = playerById.get(id);
                        return (
                          <li
                            key={id}
                            className="flex items-center justify-between gap-2 rounded border border-gray-200 px-2.5 py-1.5 dark:border-gray-700"
                          >
                            <span className="truncate">
                              {idx + 1}. {player?.fullName ?? id} ({player?.position ?? "—"})
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleQueue(id)}
                              className="text-xs text-red-600 hover:underline"
                            >
                              Remove
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                <section className="rounded-lg bg-white p-5 shadow-lg dark:bg-gray-800">
                  <h2 className="text-base font-semibold">
                    Your Mock Roster ({userTeam?.roster.length ?? 0}/{state.config.totalRounds})
                  </h2>
                  {!userTeam || userTeam.roster.length === 0 ? (
                    <p className="mt-2 text-xs text-gray-500">
                      No players drafted yet.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-1.5 text-sm">
                      {userTeam.roster.map((entry) => {
                        const player = playerById.get(entry.externalPlayerId);
                        return (
                          <li
                            key={entry.externalPlayerId}
                            className="flex items-center justify-between gap-2 rounded border border-gray-200 px-2.5 py-1.5 dark:border-gray-700"
                          >
                            <span className="truncate">
                              <span className="mr-1.5 text-xs font-semibold text-gray-500">
                                {entry.slotType === "STARTER" ? entry.position : "BN"}
                              </span>
                              {player?.fullName ?? entry.externalPlayerId}
                            </span>
                            <span className="text-xs text-gray-500">
                              Rd {entry.round}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                <section className="rounded-lg bg-white p-5 shadow-lg dark:bg-gray-800">
                  <h2 className="text-base font-semibold">
                    Recent Picks ({state.picks.length})
                  </h2>
                  {state.picks.length === 0 ? (
                    <p className="mt-2 text-xs text-gray-500">
                      You have the first pick!
                    </p>
                  ) : (
                    <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto text-xs">
                      {[...state.picks].reverse().slice(0, 20).map((pick) => (
                        <li
                          key={pick.pickNumber}
                          className={`flex items-center justify-between gap-2 rounded px-2 py-1 ${
                            pick.isUser
                              ? "bg-orange-50 font-semibold dark:bg-orange-900/20"
                              : "bg-gray-50 dark:bg-gray-700/40"
                          }`}
                        >
                          <span className="truncate">
                            #{pick.pickNumber} {pick.teamName}: {pick.player.fullName} (
                            {pick.player.position})
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          </div>
        )}
      </main>

      <WatchlistCompareDrawer
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        entries={watchlist.entries}
        timeZone={watchlist.timeZone}
        onRemove={(playerId) => void watchlist.toggleWatchlist(playerId)}
      />
    </div>
  );
}
