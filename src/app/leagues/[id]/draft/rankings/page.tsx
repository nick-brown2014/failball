"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import WatchlistButton from "@/components/players/WatchlistButton";
import WatchlistCompareDrawer from "@/components/players/WatchlistCompareDrawer";
import { useWatchlist } from "@/lib/watchlist/useWatchlist";

type Ranking = {
  externalPlayerId: string;
  fullName: string;
  position: string | null;
  nflTeam: string | null;
  weeksPlayed?: number | null;
  totalPoints?: number | null;
  avgPoints?: number | null;
  bestWeek?: number;
  worstWeek?: number;
  weeklyPoints?: Array<{ week: number; points: number }>;
  projected?: {
    totalPoints: number | null;
    avgPoints: number | null;
    games: number;
    coverage: "PROJECTED" | "PARTIAL" | "UNPROJECTED";
    isRookie: boolean;
    estimatedFields: string[];
    unprojectedFields: string[];
    rawTotalPoints: number | null;
    rawAvgPoints: number | null;
    basis: "BLEND" | "HISTORY" | "ADP" | "POSITION_MEAN" | null;
    confidence: "LOW" | "MEDIUM";
  } | null;
};

const POSITIONS = ["ALL", "QB", "RB", "WR", "TE", "ST", "DEF"];

export default function DraftRankingsPage() {
  const { id } = useParams<{ id: string }>();
  const [players, setPlayers] = useState<Ranking[]>([]);
  const [position, setPosition] = useState("ALL");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"total" | "avg" | "projected">("total");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [season, setSeason] = useState<number | null>(null);
  const [watchlistOnly, setWatchlistOnly] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const watchlist = useWatchlist(id);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const search = new URLSearchParams({
        page: String(page),
        limit: "50",
        sort,
      });
      if (position !== "ALL") search.set("position", position);
      if (query.trim()) search.set("q", query.trim());
      const response = await fetch(`/api/leagues/${id}/draft/rankings?${search}`, {
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Unable to load rankings");
      setPlayers(payload.players);
      setTotal(payload.total);
      setSeason(payload.season);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load rankings");
    } finally {
      setLoading(false);
    }
  }, [id, page, position, query, sort]);

  useEffect(() => {
    void load();
  }, [load]);

  const visiblePlayers = players.filter(
    (player) => !watchlistOnly || watchlist.isWatched(player.externalPlayerId),
  );

  return (
    <div className="research-page min-h-screen font-sans">
      <main className="mx-auto max-w-7xl px-4 py-6 sm:py-8">
        <header className="gameday-heading">
          <div>
            <Link
              href={`/leagues/${id}/draft`}
              className="text-sm font-semibold text-link hover:underline"
            >
              &larr; Back to draft
            </Link>
            <p className="ui-eyebrow mt-3">Scouting &amp; Projections</p>
            <h1 className="mt-1 text-3xl font-bold text-ink">Draft rankings</h1>
            <p className="mt-1 text-sm text-muted">
              {sort === "projected" ? "Projected" : "Historical"} Failball points for the{" "}
              {season == null ? "previous" : season} season.
            </p>
          </div>
          <div className="research-meta-strip">
            <Link
              href={`/leagues/${id}/draft/mock`}
              className="ui-button ui-button-secondary"
            >
              Solo Mock Draft
            </Link>
            <button
              type="button"
              onClick={() => setCompareOpen(true)}
              className="ui-button ui-button-secondary"
            >
              Compare Watchlist ({watchlist.entries.length})
            </button>
          </div>
        </header>

        <div className="research-callout mb-5 text-sm">
          Projected values blend last season&apos;s shrunk actual rate with a bias-corrected Rotowire projection at RB/WR/TE, and use history alone at QB/K/DEF where the projection carried no rank signal. Players without history fall back to a preseason ADP prior when available; a blank means neither history nor a usable projection is available. QB values are low confidence because no method ranked QBs in the 2024→2025 backtest.
        </div>

        <section className="ui-card overflow-hidden">
          <div className="space-y-3 border-b border-line p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
                placeholder="Search players"
                className="ui-input flex-1"
              />
              <div className="research-pill-group">
                <button
                  type="button"
                  data-active={sort === "total"}
                  onClick={() => {
                    setSort("total");
                    setPage(1);
                  }}
                  className="research-pill"
                >
                  Total
                </button>
                <button
                  type="button"
                  data-active={sort === "avg"}
                  onClick={() => {
                    setSort("avg");
                    setPage(1);
                  }}
                  className="research-pill"
                >
                  Average
                </button>
                <button
                  type="button"
                  data-active={sort === "projected"}
                  onClick={() => {
                    setSort("projected");
                    setPage(1);
                  }}
                  className="research-pill"
                >
                  Projected
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="research-pill-group">
                {POSITIONS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    data-active={position === item}
                    onClick={() => {
                      setPosition(item);
                      setPage(1);
                    }}
                    className="research-pill"
                  >
                    {item}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-pressed={watchlistOnly}
                data-active={watchlistOnly}
                onClick={() => setWatchlistOnly((current) => !current)}
                className="research-pill research-pill-watch"
              >
                {watchlistOnly ? "★ Watchlist only" : "☆ Watchlist"}
              </button>
            </div>
          </div>

          {error && (
            <div role="alert" className="research-callout-danger m-4">
              {error}
            </div>
          )}

          {loading ? (
            <p className="p-6 text-sm text-muted">Loading rankings...</p>
          ) : (
            <div>
              <div className="rankings-head" aria-hidden="true">
                <span />
                <span>Player</span>
                <span>Pos</span>
                <span>Weeks</span>
                <span>Total</span>
                <span>Avg</span>
                <span>Proj total</span>
                <span>Proj avg</span>
                <span>Best / worst</span>
              </div>

              <div className="divide-y divide-line">
                {visiblePlayers.map((player) => (
                  <div key={player.externalPlayerId}>
                    <div className="flex items-center">
                      <div className="pl-3">
                        <WatchlistButton
                          watched={watchlist.isWatched(player.externalPlayerId)}
                          busy={watchlist.busyId === player.externalPlayerId}
                          playerName={player.fullName}
                          compact
                          onToggle={() => {
                            void watchlist.toggleWatchlist(player.externalPlayerId);
                          }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpanded(
                            expanded === player.externalPlayerId ? null : player.externalPlayerId,
                          )
                        }
                        aria-expanded={expanded === player.externalPlayerId}
                        className="rankings-row-btn"
                      >
                        <span className="min-w-0">
                          <span className="block font-bold text-ink">{player.fullName}</span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                            <span>{player.nflTeam || "FA"}</span>
                            <span className="sm:hidden">· {player.position || "—"}</span>
                            {player.projected?.isRookie && (
                              <span className="weekly-cue" data-tone="provisional">
                                Rookie
                              </span>
                            )}
                            {player.projected && (
                              <span className="uppercase">{player.projected.coverage.toLowerCase()}</span>
                            )}
                          </span>
                        </span>
                        <span className="rankings-hide-mobile">
                          <span className="pos-chip">{player.position || "—"}</span>
                        </span>
                        <span className="score rankings-hide-mobile text-muted">
                          {player.weeksPlayed ?? "—"}
                        </span>
                        <span className="score rankings-hide-mobile font-semibold">
                          {player.totalPoints == null ? "—" : player.totalPoints.toFixed(2)}
                        </span>
                        <span className="score rankings-hide-mobile text-muted">
                          {player.avgPoints == null ? "—" : player.avgPoints.toFixed(2)}
                        </span>
                        <span className="score font-bold text-link">
                          {player.projected?.totalPoints == null
                            ? "—"
                            : player.projected.totalPoints.toFixed(2)}
                          {player.projected?.totalPoints != null &&
                            (player.projected.basis || player.projected.confidence === "LOW") && (
                              <span className="ml-1 text-[10px] font-semibold lowercase text-muted">
                                {player.projected.basis?.toLowerCase().replace("_", " ")}
                                {player.projected.confidence === "LOW" ? " low" : ""}
                              </span>
                            )}
                        </span>
                        <span className="score rankings-hide-mobile text-muted">
                          {player.projected?.avgPoints == null
                            ? "—"
                            : player.projected.avgPoints.toFixed(2)}
                        </span>
                        <span className="score rankings-hide-mobile text-muted">
                          {player.bestWeek == null
                            ? "—"
                            : `${player.bestWeek.toFixed(2)} / ${player.worstWeek?.toFixed(2)}`}
                        </span>
                      </button>
                    </div>

                    {expanded === player.externalPlayerId && (
                      <div className="border-t border-line bg-[var(--surface-chalk)] px-4 py-3 text-xs">
                        {player.weeklyPoints && (
                          <div>
                            <div className="ui-eyebrow mb-2">Weekly points</div>
                            <div className="flex flex-wrap gap-1.5">
                              {player.weeklyPoints.map((week) => (
                                <span key={week.week} className="score policy-chip bg-surface">
                                  W{week.week}: {week.points.toFixed(2)}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {player.projected && (
                          <div className="score mt-3 text-muted">
                            Raw projection:{" "}
                            {player.projected.rawAvgPoints == null
                              ? "—"
                              : `${player.projected.rawAvgPoints.toFixed(2)} / g`}
                          </div>
                        )}
                        {player.projected?.estimatedFields.length ? (
                          <div className="mt-2.5">
                            <div className="ui-eyebrow">Estimated from calibrated rates</div>
                            <div className="mt-1 text-muted">
                              {player.projected.estimatedFields.join(", ")}
                            </div>
                          </div>
                        ) : null}
                        {player.projected?.unprojectedFields.length ? (
                          <div className="mt-2.5">
                            <div className="ui-eyebrow">Not projected — charting only</div>
                            <div className="mt-1 text-muted">
                              {player.projected.unprojectedFields.join(", ")}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                ))}
                {visiblePlayers.length === 0 && (
                  <div className="p-6">
                    <div className="ui-empty text-sm">No historical data found.</div>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm">
            <span className="score text-muted">{total} players</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((value) => value - 1)}
                className="ui-button ui-button-secondary min-h-9 px-3 py-1 text-xs"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page * 50 >= total}
                onClick={() => setPage((value) => value + 1)}
                className="ui-button ui-button-secondary min-h-9 px-3 py-1 text-xs"
              >
                Next
              </button>
            </div>
          </div>
        </section>

        {compareOpen && (
          <WatchlistCompareDrawer
            entries={watchlist.entries}
            busyId={watchlist.busyId}
            onRemove={(externalPlayerId) => {
              void watchlist.toggleWatchlist(externalPlayerId);
            }}
            onClose={() => setCompareOpen(false)}
          />
        )}
      </main>
    </div>
  );
}
