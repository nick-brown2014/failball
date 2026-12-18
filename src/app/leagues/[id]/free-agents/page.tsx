"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { waiverAvailabilityLabel, type WaiverAvailability } from "@/lib/waivers/display";
import WatchlistButton from "@/components/players/WatchlistButton";
import WatchlistCompareDrawer from "@/components/players/WatchlistCompareDrawer";
import {
  InjuryPill,
  KickoffByeBadge,
  ProjectionBadge,
} from "@/components/players/WeeklyCues";
import { useWatchlist } from "@/lib/watchlist/useWatchlist";
import type {
  WeeklyPlayerCue,
  WeeklyProjectionSummary,
} from "@/lib/projections/weekly";

interface Player {
  externalPlayerId: string;
  fullName: string;
  position: string;
  nflTeam: string | null;
  injuryStatus: string | null;
  eligibility?: WaiverAvailability;
  cue?: WeeklyPlayerCue | null;
  projection?: WeeklyProjectionSummary | null;
}

interface RosterSlot {
  externalPlayerId: string;
  player: Player | null;
}

interface LeaguePayload {
  userId: string;
  error?: string;
  league: {
    teams: Array<{ id: string; name: string; user: { id: string } }>;
  };
}

interface RosterPayload {
  error?: string;
  roster: { slots: RosterSlot[]; counts: { total: number } };
}

const POSITIONS = ["QB", "RB", "WR", "TE", "ST", "DEF"];

export default function FreeAgentsPage() {
  const params = useParams<{ id: string }>();
  const leagueId = params.id;
  const [players, setPlayers] = useState<Player[]>([]);
  const [timeZone, setTimeZone] = useState("UTC");
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState("");
  const [watchlistOnly, setWatchlistOnly] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [page, setPage] = useState(1);
  const watchlist = useWatchlist(leagueId);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [teamName, setTeamName] = useState("");
  const [roster, setRoster] = useState<RosterSlot[]>([]);
  const [rosterCount, setRosterCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [pendingAdd, setPendingAdd] = useState<Player | null>(null);
  const [dropId, setDropId] = useState("");

  const loadRoster = useCallback(
    async (nextTeamId: string) => {
      const response = await fetch(
        `/api/leagues/${leagueId}/teams/${nextTeamId}/roster`,
        { cache: "no-store" },
      );
      const payload = (await response.json()) as RosterPayload;
      if (!response.ok) throw new Error(payload.error || "Unable to load roster");
      setRoster(payload.roster.slots);
      setRosterCount(payload.roster.counts.total);
    },
    [leagueId],
  );

  useEffect(() => {
    let cancelled = false;
    const loadLeague = async () => {
      try {
        const response = await fetch(`/api/leagues/${leagueId}`, { cache: "no-store" });
        const payload = (await response.json()) as LeaguePayload;
        if (!response.ok) throw new Error(payload.error || "Unable to load league");
        const ownTeam = payload.league.teams.find(
          (team: LeaguePayload["league"]["teams"][number]) =>
            team.user.id === payload.userId,
        );
        if (!ownTeam) throw new Error("You do not have a team in this league");
        if (cancelled) return;
        setTeamId(ownTeam.id);
        setTeamName(ownTeam.name);
        await loadRoster(ownTeam.id);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to load free agents");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadLeague();
    return () => {
      cancelled = true;
    };
  }, [leagueId, loadRoster]);

  const loadPlayers = useCallback(async () => {
    setSearching(true);
    try {
      const search = new URLSearchParams({
        page: String(page),
        limit: "25",
      });
      if (query.trim()) search.set("q", query.trim());
      if (position) search.set("position", position);
      if (watchlistOnly) search.set("watchlistOnly", "1");
      const response = await fetch(`/api/leagues/${leagueId}/free-agents?${search}`, {
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Unable to search free agents");
      setPlayers(payload.players);
      setTimeZone(payload.timeZone);
      setTotal(payload.total);
      setHasMore(payload.hasMore);
      setActionError("");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to search free agents");
    } finally {
      setSearching(false);
    }
  }, [leagueId, page, position, query, watchlistOnly]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadPlayers(), 250);
    return () => window.clearTimeout(timer);
  }, [loadPlayers]);

  const submitTransaction = async (addPlayer: Player, dropPlayerId?: string) => {
    if (!teamId) return;
    setBusy(addPlayer.externalPlayerId);
    setActionError("");
    try {
      const response = await fetch(
        `/api/leagues/${leagueId}/teams/${teamId}/transactions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            addPlayerId: addPlayer.externalPlayerId,
            ...(dropPlayerId ? { dropPlayerId } : {}),
          }),
        },
      );
      const payload = await response.json();
      if (!response.ok) {
        if (payload.code === "ROSTER_FULL" || payload.code === "BENCH_FULL") {
          setPendingAdd(addPlayer);
          setDropId("");
        }
        if (payload.code === "PLAYER_ON_WAIVERS") {
          setPendingAdd(null);
          await loadPlayers();
        }
        throw new Error(payload.error || "Unable to add player");
      }
      await loadRoster(teamId);
      setPendingAdd(null);
      setDropId("");
      await loadPlayers();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to add player");
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted">
        Loading...
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen w-full font-sans">
        <main className="mx-auto max-w-3xl px-4 py-12 text-center">
          <h1 className="mb-3 text-2xl font-bold">Unable to Load Free Agents</h1>
          <p className="mb-4 text-muted">{error}</p>
          <Link href={`/leagues/${leagueId}/overview`} className="font-semibold text-link hover:underline">
            Return to league
          </Link>
        </main>
      </div>
    );
  }

  const dropSlot = roster.find((slot) => slot.externalPlayerId === dropId);

  return (
    <div className="research-page min-h-screen w-full font-sans">
      <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">
        <header className="gameday-heading">
          <div>
            <Link
              href={`/leagues/${leagueId}/overview`}
              className="text-sm font-semibold text-link hover:underline"
            >
              &larr; Back to league
            </Link>
            <p className="ui-eyebrow mt-3">Player Market</p>
            <h1 className="mt-1 text-3xl font-bold text-ink">Free Agents</h1>
            <p className="mt-1 text-sm text-muted">
              Add players to {teamName} (<span className="score">{rosterCount}</span> rostered)
            </p>
          </div>
          <div className="research-meta-strip">
            <span className="score policy-chip">
              {total} available player{total === 1 ? "" : "s"}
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

        <section className="ui-card research-section">
          <div className="research-toolbar">
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              placeholder="Search by name"
              className="ui-input"
            />
            <select
              aria-label="Filter by position"
              value={position}
              onChange={(event) => {
                setPosition(event.target.value);
                setPage(1);
              }}
              className="ui-input"
            >
              <option value="">All positions</option>
              {POSITIONS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-pressed={watchlistOnly}
              data-active={watchlistOnly}
              onClick={() => {
                setWatchlistOnly((current) => !current);
                setPage(1);
              }}
              className="research-pill research-pill-watch min-h-11 px-3.5 text-sm"
            >
              {watchlistOnly ? "★ Watchlist only" : "☆ Watchlist"}
            </button>
          </div>

          {actionError && (
            <div role="alert" className="research-callout-danger mt-4">
              {actionError}
            </div>
          )}

          {pendingAdd && (
            <div className="research-callout mt-4">
              <p className="font-bold">
                Your roster is full. Drop a player to add {pendingAdd.fullName}.
              </p>
              <p className="mt-1 text-xs text-muted">
                Roster impact: + {pendingAdd.fullName} ({pendingAdd.position})
                {dropSlot
                  ? ` · − ${dropSlot.player?.fullName ?? dropSlot.externalPlayerId}`
                  : " · Choose a player to release"}
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <select
                  value={dropId}
                  onChange={(event) => setDropId(event.target.value)}
                  className="ui-input flex-1"
                >
                  <option value="">Choose a player to drop</option>
                  {roster.map((slot) => (
                    <option key={slot.externalPlayerId} value={slot.externalPlayerId}>
                      {slot.player?.fullName ?? slot.externalPlayerId}
                    </option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void submitTransaction(pendingAdd, dropId)}
                    disabled={!dropId || busy !== null}
                    className="ui-button ui-button-primary flex-1 sm:flex-none"
                  >
                    Add and drop
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingAdd(null)}
                    className="ui-button ui-button-secondary"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="mt-4 flex items-center justify-between text-xs font-semibold text-muted">
            <span>{searching ? "Searching..." : `Page ${page}`}</span>
            <span className="score">{players.length} shown</span>
          </div>

          <ul className="research-list mt-3">
            {players.map((player) => (
              <li key={player.externalPlayerId} className="research-row">
                <div className="research-row-main">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="pos-chip">{player.position}</span>
                    <Link
                      href={`/players/${player.externalPlayerId}`}
                      className="research-row-name"
                    >
                      {player.fullName}
                    </Link>
                    <span className="text-xs font-semibold text-muted">
                      {player.nflTeam || "FA"}
                    </span>
                    <InjuryPill status={player.injuryStatus} />
                    <KickoffByeBadge cue={player.cue} />
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <ProjectionBadge projection={player.projection} />
                    {player.eligibility?.reason && (
                      <span className="policy-chip">
                        {waiverAvailabilityLabel(player.eligibility, timeZone)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="research-row-actions">
                  <WatchlistButton
                    watched={watchlist.isWatched(player.externalPlayerId)}
                    busy={watchlist.busyId === player.externalPlayerId}
                    playerName={player.fullName}
                    onToggle={() => {
                      void watchlist.toggleWatchlist(player.externalPlayerId);
                    }}
                  />
                  {player.eligibility?.claimsOpen ? (
                    <Link
                      href={`/leagues/${leagueId}/waivers?q=${encodeURIComponent(player.fullName)}`}
                      className="ui-button ui-button-primary min-h-9 px-3.5 py-1.5 text-xs"
                    >
                      Claim
                    </Link>
                  ) : player.eligibility?.reason === "processing" ? (
                    <span className="ui-badge" data-tone="scheduled">
                      On waivers
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void submitTransaction(player)}
                      disabled={busy !== null}
                      className="ui-button ui-button-primary min-h-9 px-3.5 py-1.5 text-xs"
                    >
                      {busy === player.externalPlayerId ? "Adding..." : "Add"}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>

          {players.length === 0 && !searching && (
            <div className="ui-empty mt-3 text-sm">
              {watchlistOnly
                ? "No saved watchlist players match the current filter."
                : "No free agents match the current filter."}
            </div>
          )}

          <div className="mt-5 flex items-center justify-between border-t border-line pt-4">
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={page === 1 || searching}
              className="ui-button ui-button-secondary min-h-9 px-3.5 py-1.5 text-xs"
            >
              Previous
            </button>
            <span className="score text-xs text-muted">Page {page}</span>
            <button
              type="button"
              onClick={() => setPage((current) => current + 1)}
              disabled={!hasMore || searching}
              className="ui-button ui-button-secondary min-h-9 px-3.5 py-1.5 text-xs"
            >
              Next
            </button>
          </div>
        </section>

        {compareOpen && (
          <WatchlistCompareDrawer
            entries={watchlist.entries}
            timeZone={timeZone}
            busyId={watchlist.busyId}
            onRemove={(id) => {
              void watchlist.toggleWatchlist(id);
            }}
            onClose={() => setCompareOpen(false)}
          />
        )}
      </main>
    </div>
  );
}
