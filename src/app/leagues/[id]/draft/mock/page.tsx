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
        Math.min(
          payload.settings.rosterSize || 15,
          Math.floor(payload.players.length / defaultTeams) || 1,
        ),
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
      <div className="mx-auto max-w-7xl px-4 py-10 text-sm text-muted">
        Loading mock draft pool...
      </div>
    );
  }

  if (error || !poolData) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10">
        <div role="alert" className="research-callout-danger">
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
    <div className="research-page min-h-screen font-sans">
      <main className="mx-auto max-w-7xl px-4 py-6 sm:py-8">
        <header className="gameday-heading">
          <div>
            <Link
              href={`/leagues/${leagueId}/draft`}
              className="text-sm font-semibold text-link hover:underline"
            >
              &larr; Back to live draft room
            </Link>
            <p className="ui-eyebrow mt-3">Practice Room</p>
            <h1 className="mt-1 text-3xl font-bold text-ink">Solo Mock Draft</h1>
            <p className="mt-1 text-sm text-muted">
              Practice against ranked Failball bots using {poolData.league.name}&apos;s scoring rules.
            </p>
          </div>
          <div className="research-meta-strip">
            <span className="ui-badge" data-tone="final">
              Practice mode · Zero league writes
            </span>
            <button
              type="button"
              onClick={() => setCompareOpen(true)}
              className="ui-button ui-button-secondary"
            >
              Compare Watchlist ({watchlist.entries.length})
            </button>
          </div>
        </header>

        {/* Setup / Reset Controls */}
        <section className="ui-card research-section">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <label className="text-sm font-medium text-ink">
              <span className="block text-xs font-bold uppercase tracking-wide text-muted">
                Draft type
              </span>
              <select
                value={draftType}
                onChange={(event) =>
                  setDraftType(event.target.value as "SNAKE" | "LINEAR")
                }
                className="ui-input mt-1"
              >
                <option value="SNAKE">Snake</option>
                <option value="LINEAR">Linear</option>
              </select>
            </label>

            <label className="text-sm font-medium text-ink">
              <span className="block text-xs font-bold uppercase tracking-wide text-muted">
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
                className="ui-input mt-1"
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

            <label className="text-sm font-medium text-ink">
              <span className="block text-xs font-bold uppercase tracking-wide text-muted">
                Rounds
              </span>
              <select
                value={totalRounds}
                onChange={(event) => setTotalRounds(Number(event.target.value))}
                className="ui-input mt-1"
              >
                {Array.from(new Set([1, 2, 4, 6, 10, 15, maxRoundsForPool]))
                  .filter((r) => r >= 1 && r <= maxRoundsForPool)
                  .sort((a, b) => a - b)
                  .map((rounds) => (
                    <option key={rounds} value={rounds}>
                      {rounds} {rounds === 1 ? "round" : "rounds"}
                    </option>
                  ))}
              </select>
            </label>

            <label className="text-sm font-medium text-ink">
              <span className="block text-xs font-bold uppercase tracking-wide text-muted">
                Your draft slot
              </span>
              <select
                value={userSeat}
                onChange={(event) => setUserSeat(Number(event.target.value))}
                className="ui-input mt-1"
              >
                {Array.from({ length: teamCount }, (_, i) => i + 1).map((seat) => (
                  <option key={seat} value={seat}>
                    Pick #{seat}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-end">
              <button
                type="button"
                onClick={() => startMockDraft()}
                className="ui-button ui-button-primary w-full"
              >
                {state ? "Restart Mock Draft" : "Start Mock Draft"}
              </button>
            </div>
          </div>
        </section>

        {/* Completed Recap */}
        {state?.status === "COMPLETED" && recap && (
          <section className="mt-6 space-y-6">
            <div className="ui-card research-section border-t-4 border-t-turf">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="ui-eyebrow">Practice Complete</p>
                  <h2 className="mt-1 text-2xl font-bold">Mock Draft Recap</h2>
                  <p className="mt-1 text-sm text-muted">
                    {recap.totalPicks} picks completed · Practice only (real league tables untouched).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => startMockDraft()}
                  className="ui-button ui-button-primary"
                >
                  Run Another Mock Draft
                </button>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="research-stat-tile">
                  <p className="ui-eyebrow">Projected Season</p>
                  <p className="score mt-1 text-2xl font-bold text-link">
                    {recap.userTeam.projectedSeasonTotal.toFixed(2)} pts
                  </p>
                </div>
                <div className="research-stat-tile">
                  <p className="ui-eyebrow">Projected Weekly Avg</p>
                  <p className="score mt-1 text-2xl font-bold text-ink">
                    {recap.userTeam.projectedWeeklyAvg.toFixed(2)} pts
                  </p>
                </div>
                <div className="research-stat-tile">
                  <p className="ui-eyebrow">Rank vs Bots</p>
                  <p className="score mt-1 text-2xl font-bold text-ink">
                    #{recap.userRankAmongTeams} of {state.config.teamCount}
                  </p>
                </div>
                <div className="research-stat-tile">
                  <p className="ui-eyebrow">Roster Split</p>
                  <p className="score mt-1 text-2xl font-bold text-ink">
                    {recap.userTeam.startersCount} S · {recap.userTeam.benchCount} BN
                  </p>
                </div>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="ui-card research-section min-w-0">
                <p className="ui-eyebrow">Your Team</p>
                <h3 className="mt-1 text-lg font-bold">Your Drafted Roster</h3>
                <div className="research-list mt-3">
                  {[...recap.userStarters, ...recap.userBench].map((entry) => (
                    <div
                      key={entry.externalPlayerId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-surface px-3 py-2 text-sm"
                    >
                      <div className="min-w-0">
                        <span className="pos-chip mr-2">
                          {entry.slotType === "STARTER" ? entry.position : "BN"}
                        </span>
                        <span className="font-semibold">{entry.player.fullName}</span>
                        <span className="score ml-2 text-xs text-muted">
                          {entry.player.nflTeam || "FA"} · Rd {entry.round} (#{entry.pickNumber})
                        </span>
                      </div>
                      <span className="score font-bold text-link">
                        {entry.player.projectedTotalPoints != null
                          ? `${entry.player.projectedTotalPoints.toFixed(1)} proj`
                          : "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="ui-card research-section min-w-0">
                <p className="ui-eyebrow">Simulation Summary</p>
                <h3 className="mt-1 text-lg font-bold">Projected Team Standings</h3>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr>
                        <th className="px-2 py-2.5">Rank</th>
                        <th className="px-2 py-2.5">Team</th>
                        <th className="px-2 py-2.5">Picks</th>
                        <th className="px-2 py-2.5 text-right">Proj Season</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recap.teamStandings.map((team, idx) => (
                        <tr
                          key={team.teamId}
                          className={team.isUser ? "bg-[var(--status-provisional-surface)] font-semibold" : ""}
                        >
                          <td className="score px-2 py-2.5">#{idx + 1}</td>
                          <td className="px-2 py-2.5">
                            {team.teamName} (Slot {team.seat})
                          </td>
                          <td className="score px-2 py-2.5">{team.picksCount}</td>
                          <td className="score px-2 py-2.5 text-right font-bold text-link">
                            {team.projectedSeasonTotal.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="ui-card research-section min-w-0">
              <p className="ui-eyebrow">Pick-by-Pick Log</p>
              <h3 className="mt-1 text-lg font-bold">Full Mock Draft Board</h3>
              <div className="mt-3 max-h-96 overflow-auto">
                <table className="w-full min-w-[32rem] text-left text-sm">
                  <thead className="sticky top-0">
                    <tr>
                      <th className="px-3 py-2.5">Pick</th>
                      <th className="px-3 py-2.5">Team</th>
                      <th className="px-3 py-2.5">Player</th>
                      <th className="px-3 py-2.5">Pos</th>
                      <th className="px-3 py-2.5 text-right">Proj</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.picks.map((pick) => (
                      <tr
                        key={pick.pickNumber}
                        className={pick.isUser ? "bg-[var(--status-provisional-surface)]" : ""}
                      >
                        <td className="score px-3 py-2 text-xs text-muted">
                          Rd {pick.round}.{pick.pickInRound} (#{pick.pickNumber})
                        </td>
                        <td className="px-3 py-2 font-semibold">{pick.teamName}</td>
                        <td className="px-3 py-2">{pick.player.fullName}</td>
                        <td className="px-3 py-2">
                          <span className="pos-chip">{pick.player.position}</span>
                        </td>
                        <td className="score px-3 py-2 text-right font-semibold text-link">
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
            <section className="draft-clock-banner flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="score text-xs font-bold uppercase tracking-[0.12em] text-primary">
                  Round {state.currentRound} of {state.config.totalRounds} · Pick #{state.currentPick}
                </p>
                <p className="mt-1 text-xl font-bold text-surface">
                  On the clock: {onClock?.name ?? "Your Team"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleAutopick}
                  className="draft-inverse-btn"
                >
                  Autopick for me
                </button>
                <button
                  type="button"
                  onClick={handleSimRemaining}
                  className="ui-button ui-button-primary"
                >
                  Sim remaining picks
                </button>
              </div>
            </section>

            <div className="grid gap-6 lg:grid-cols-12">
              {/* Player Pool */}
              <section className="ui-card research-section min-w-0 lg:col-span-8">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search available players..."
                    className="ui-input flex-1"
                  />
                  <button
                    type="button"
                    aria-pressed={watchlistOnly}
                    data-active={watchlistOnly}
                    onClick={() => setWatchlistOnly((value) => !value)}
                    className="research-pill research-pill-watch shrink-0"
                  >
                    ★ Watchlist only ({watchlist.watchedIds.size})
                  </button>
                </div>

                <div className="research-pill-group mt-3">
                  {POSITIONS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      data-active={position === item}
                      onClick={() => setPosition(item)}
                      className="research-pill"
                    >
                      {item}
                    </button>
                  ))}
                </div>

                <ul className="research-list mt-4">
                  {availablePlayers.slice(0, 40).map((player) => {
                    const queued = state.queue.includes(player.externalPlayerId);
                    return (
                      <li key={player.externalPlayerId} className="research-row">
                        <div className="research-row-main">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="score text-xs font-bold text-muted">
                              #{player.rank}
                            </span>
                            <span className="research-row-name">{player.fullName}</span>
                            <span className="pos-chip">{player.position}</span>
                            <span className="text-xs font-semibold text-muted">
                              {player.nflTeam || "FA"}
                            </span>
                            <InjuryPill status={player.injuryStatus} />
                            <KickoffByeBadge cue={player.cue} />
                          </div>
                          <div className="mt-1">
                            <ProjectionBadge projection={player.projection} />
                          </div>
                        </div>

                        <div className="research-row-actions">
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
                            data-active={queued}
                            onClick={() => toggleQueue(player.externalPlayerId)}
                            className="research-pill research-pill-watch"
                          >
                            {queued ? "Queued" : "Queue"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUserPick(player.externalPlayerId)}
                            className="ui-button ui-button-primary min-h-9 px-3 py-1.5 text-xs"
                          >
                            Draft
                          </button>
                        </div>
                      </li>
                    );
                  })}
                  {availablePlayers.length === 0 && (
                    <li className="ui-empty text-sm">
                      No available players match the current filter.
                    </li>
                  )}
                </ul>
              </section>

              {/* Sidebar: Queue, My Roster, Recent Picks */}
              <div className="min-w-0 space-y-6 lg:col-span-4">
                <section className="ui-card research-section">
                  <p className="ui-eyebrow">Autopick Order</p>
                  <h2 className="mt-0.5 text-base font-bold">
                    Your Queue ({state.queue.length})
                  </h2>
                  {state.queue.length === 0 ? (
                    <p className="mt-2 text-xs text-muted">
                      Queue players to guide Autopick and Sim Remaining.
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-1.5 text-sm">
                      {state.queue.map((id, idx) => {
                        const player = playerById.get(id);
                        return (
                          <li
                            key={id}
                            className="flex items-center justify-between gap-2 rounded border border-line bg-subtle/40 px-2.5 py-2"
                          >
                            <span className="truncate font-medium">
                              <span className="score mr-1 text-xs text-muted">{idx + 1}.</span>
                              {player?.fullName ?? id}{" "}
                              <span className="pos-chip ml-1">{player?.position ?? "—"}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleQueue(id)}
                              className="text-xs font-bold text-crimson hover:underline"
                            >
                              Remove
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                <section className="ui-card research-section">
                  <p className="ui-eyebrow">Lineup Tracker</p>
                  <h2 className="mt-0.5 text-base font-bold">
                    Your Mock Roster ({userTeam?.roster.length ?? 0}/{state.config.totalRounds})
                  </h2>
                  {!userTeam || userTeam.roster.length === 0 ? (
                    <p className="mt-2 text-xs text-muted">No players drafted yet.</p>
                  ) : (
                    <ul className="mt-3 space-y-1.5 text-sm">
                      {userTeam.roster.map((entry) => {
                        const player = playerById.get(entry.externalPlayerId);
                        return (
                          <li
                            key={entry.externalPlayerId}
                            className="flex items-center justify-between gap-2 rounded border border-line bg-surface px-2.5 py-2"
                          >
                            <span className="truncate font-medium">
                              <span className="pos-chip mr-1.5">
                                {entry.slotType === "STARTER" ? entry.position : "BN"}
                              </span>
                              {player?.fullName ?? entry.externalPlayerId}
                            </span>
                            <span className="score shrink-0 text-xs text-muted">
                              Rd {entry.round}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                <section className="ui-card research-section">
                  <p className="ui-eyebrow">Live Ticker</p>
                  <h2 className="mt-0.5 text-base font-bold">
                    Recent Picks ({state.picks.length})
                  </h2>
                  {state.picks.length === 0 ? (
                    <p className="mt-2 text-xs text-muted">You have the first pick!</p>
                  ) : (
                    <ul className="mt-3 max-h-64 space-y-1.5 overflow-y-auto text-xs">
                      {[...state.picks]
                        .reverse()
                        .slice(0, 20)
                        .map((pick) => (
                          <li
                            key={pick.pickNumber}
                            className={`flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 ${
                              pick.isUser
                                ? "border-link bg-[var(--status-provisional-surface)] font-semibold"
                                : "border-line bg-subtle/40"
                            }`}
                          >
                            <span className="truncate">
                              <span className="score mr-1 text-muted">#{pick.pickNumber}</span>
                              {pick.teamName}: {pick.player.fullName} ({pick.player.position})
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
