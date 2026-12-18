"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  formatWaiverClear,
  waiverAvailabilityLabel,
  type WaiverAvailability,
} from "@/lib/waivers/display";
import WatchlistButton from "@/components/players/WatchlistButton";
import WatchlistCompareDrawer from "@/components/players/WatchlistCompareDrawer";
import {
  InjuryPill,
  KickoffByeBadge,
  ProjectionBadge,
} from "@/components/players/WeeklyCues";
import type { BadgeTone } from "@/components/ui";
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
}

type WaiverPlayer = Player & {
  eligibility: WaiverAvailability;
  cue?: WeeklyPlayerCue | null;
  projection?: WeeklyProjectionSummary | null;
};

interface Claim {
  id: string;
  teamId: string;
  teamName: string;
  externalPlayerId: string;
  player: Player | null;
  dropPlayerId: string | null;
  dropPlayer: Player | null;
  priority: number;
  faabBid: number | null;
  status: "PENDING" | "APPROVED" | "FAILED" | "CANCELLED";
  week: number;
  createdAt: string;
  processedAt: string | null;
  failureReason: string | null;
  eligibility?: WaiverAvailability;
}

interface WaiverPayload {
  error?: string;
  week: number;
  season: number;
  waiverType: "ROLLING" | "FAAB" | "RESET_WEEKLY";
  nextClear: string;
  timeZone: string;
  priorityOrder: Array<{ id: string; name: string; waiverPriority: number }>;
  role: string;
  team: {
    id: string;
    name: string;
    waiverPriority: number;
    faabBudget: number;
  } | null;
  pendingClaims: Claim[];
  processedClaims: Claim[];
}

interface RosterSlot {
  externalPlayerId: string;
  player: Player | null;
}

const POSITIONS = ["QB", "RB", "WR", "TE", "ST", "DEF"];

const STATUS_TONE: Record<Claim["status"], BadgeTone> = {
  PENDING: "provisional",
  APPROVED: "final",
  FAILED: "stale",
  CANCELLED: "scheduled",
};

export default function WaiversPage() {
  const params = useParams<{ id: string }>();
  const leagueId = params.id;

  const [data, setData] = useState<WaiverPayload | null>(null);
  const [roster, setRoster] = useState<RosterSlot[]>([]);
  const [players, setPlayers] = useState<WaiverPlayer[]>([]);
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState("");
  const [watchlistOnly, setWatchlistOnly] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [selected, setSelected] = useState<WaiverPlayer | null>(null);
  const watchlist = useWatchlist(leagueId);
  const [bid, setBid] = useState("0");
  const [dropId, setDropId] = useState("");
  const [claimPriority, setClaimPriority] = useState("");
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const loadWaivers = useCallback(async () => {
    const response = await fetch(`/api/leagues/${leagueId}/waivers`, {
      cache: "no-store",
    });
    const payload = (await response.json()) as WaiverPayload;
    if (!response.ok) throw new Error(payload.error || "Unable to load waivers");
    setData(payload);
    return payload;
  }, [leagueId]);

  const loadRoster = useCallback(
    async (teamId: string) => {
      const response = await fetch(
        `/api/leagues/${leagueId}/teams/${teamId}/roster`,
        { cache: "no-store" },
      );
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Unable to load roster");
      setRoster(payload.roster.slots as RosterSlot[]);
    },
    [leagueId],
  );

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const payload = await loadWaivers();
        if (cancelled) return;
        if (payload.team) await loadRoster(payload.team.id);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to load waivers");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [loadRoster, loadWaivers]);

  const loadPlayers = useCallback(async () => {
    setSearching(true);
    try {
      const search = new URLSearchParams({ page: "1", limit: "25", onWaivers: "1" });
      if (query.trim()) search.set("q", query.trim());
      if (position) search.set("position", position);
      if (watchlistOnly) search.set("watchlistOnly", "1");
      const response = await fetch(
        `/api/leagues/${leagueId}/free-agents?${search}`,
        { cache: "no-store" },
      );
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Unable to search players");
      setPlayers(payload.players as WaiverPlayer[]);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to search players");
    } finally {
      setSearching(false);
    }
  }, [leagueId, position, query, watchlistOnly]);

  useEffect(() => {
    setQuery(new URLSearchParams(window.location.search).get("q") ?? "");
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadPlayers(), 250);
    return () => window.clearTimeout(timer);
  }, [loadPlayers]);

  const submitClaim = async () => {
    if (!selected || !data) return;
    setBusy(true);
    setActionError("");
    setMessage("");
    try {
      const response = await fetch(`/api/leagues/${leagueId}/waivers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          externalPlayerId: selected.externalPlayerId,
          ...(dropId ? { dropPlayerId: dropId } : {}),
          ...(data.waiverType === "FAAB" ? { faabBid: Number(bid) } : {}),
          ...(claimPriority ? { priority: Number(claimPriority) } : {}),
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Unable to submit claim");
      setSelected(null);
      setDropId("");
      setBid("0");
      setClaimPriority("");
      setMessage("Waiver claim submitted");
      await loadWaivers();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to submit claim");
    } finally {
      setBusy(false);
    }
  };

  const processWaiversNow = async () => {
    setBusy(true);
    setActionError("");
    setMessage("");
    try {
      const response = await fetch(`/api/leagues/${leagueId}/waivers/process`, {
        method: "POST",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Unable to process waivers");
      setMessage(
        `Processed ${payload.summary.processed} claim(s): ${payload.summary.approved} approved, ${payload.summary.failed} failed`,
      );
      const next = await loadWaivers();
      if (next.team) await loadRoster(next.team.id);
      await loadPlayers();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to process waivers");
    } finally {
      setBusy(false);
    }
  };

  const cancelClaim = async (claimId: string) => {
    setBusy(true);
    setActionError("");
    setMessage("");
    try {
      const response = await fetch(
        `/api/leagues/${leagueId}/waivers?claimId=${encodeURIComponent(claimId)}`,
        { method: "DELETE" },
      );
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Unable to cancel claim");
      setMessage("Waiver claim cancelled");
      await loadWaivers();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to cancel claim");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted">
        Loading...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen w-full font-sans">
        <main className="mx-auto max-w-3xl px-4 py-12 text-center">
          <h1 className="mb-3 text-2xl font-bold">Unable to Load Waivers</h1>
          <p className="mb-4 text-muted">{error}</p>
          <Link
            href={`/leagues/${leagueId}/overview`}
            className="font-semibold text-link hover:underline"
          >
            Return to league
          </Link>
        </main>
      </div>
    );
  }

  const myPending = data.pendingClaims.filter(
    (claim) => claim.teamId === data.team?.id,
  );
  const otherPending = data.pendingClaims.filter(
    (claim) => claim.teamId !== data.team?.id,
  );
  const nextPriority = Math.max(0, ...myPending.map((claim) => claim.priority)) + 1;
  const selectedDropSlot = roster.find((slot) => slot.externalPlayerId === dropId);
  const numericBid = Number(bid) || 0;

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
            <p className="ui-eyebrow mt-3">
              Week {data.week} · {data.waiverType.replace("_", " ")} Waivers
            </p>
            <h1 className="mt-1 text-3xl font-bold text-ink">Waiver Wire</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="policy-chip">
                Next scheduled clear: {formatWaiverClear(data.nextClear, data.timeZone)}
              </span>
            </div>
          </div>

          {data.team && (
            <div className="research-stat-tile min-w-44">
              <p className="ui-eyebrow">{data.team.name}</p>
              {data.waiverType === "FAAB" ? (
                <p className="score mt-1 text-lg font-bold text-link">
                  FAAB remaining: ${data.team.faabBudget.toFixed(2)}
                </p>
              ) : (
                <p className="score mt-1 text-lg font-bold text-ink">
                  Waiver priority: #{data.team.waiverPriority}
                </p>
              )}
            </div>
          )}
        </header>

        {actionError && (
          <div role="alert" className="research-callout-danger mb-5">
            {actionError}
          </div>
        )}
        {!actionError && message && (
          <div role="status" className="research-callout-success mb-5">
            {message}
          </div>
        )}

        {data.role === "COMMISSIONER" && (
          <div className="ui-card mb-6 flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-primary p-4">
            <div>
              <p className="ui-eyebrow">Commissioner Action</p>
              <p className="mt-0.5 text-sm text-muted">
                Only claims whose deadline has passed can be processed.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void processWaiversNow()}
              disabled={busy}
              className="ui-button ui-button-primary"
            >
              {busy ? "Working..." : "Process eligible waivers"}
            </button>
          </div>
        )}

        <section className="ui-card research-section mb-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="ui-eyebrow">Claim Policy</p>
              <h2 className="mt-0.5 text-xl font-bold">Claim ordering</h2>
            </div>
            <span className="ui-badge" data-tone="scheduled">
              {data.waiverType.replace("_", " ")}
            </span>
          </div>
          <p className="mt-2 text-sm text-muted">
            {data.waiverType === "FAAB"
              ? "Highest FAAB bid wins. Ties go to the team with higher waiver priority."
              : "Teams with higher waiver priority (lower number) go first."}
            {" Then lower claim order comes first, followed by earlier submission."}
          </p>
          <ol className="mt-3 flex flex-wrap gap-2 text-xs">
            {data.priorityOrder.map((team) => {
              const isOwn = team.id === data.team?.id;
              return (
                <li
                  key={team.id}
                  className={`policy-chip ${
                    isOwn ? "border-link bg-[var(--status-provisional-surface)] font-bold text-ink" : ""
                  }`}
                >
                  <span className="score text-link">#{team.waiverPriority}</span>
                  <span>{team.name}</span>
                </li>
              );
            })}
          </ol>
        </section>

        <section className="ui-card research-section mb-6">
          <div className="research-section-head">
            <div>
              <p className="ui-eyebrow">Eligible Pool</p>
              <h2 className="mt-0.5 text-xl font-bold">Submit a Claim</h2>
            </div>
            <button
              type="button"
              onClick={() => setCompareOpen(true)}
              className="ui-button ui-button-secondary"
            >
              Compare Watchlist ({watchlist.entries.length})
            </button>
          </div>

          {!data.team ? (
            <div className="ui-empty text-sm">You do not have a team in this league.</div>
          ) : (
            <>
              <div className="research-toolbar">
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search players on waivers"
                  className="ui-input"
                />
                <select
                  aria-label="Filter by position"
                  value={position}
                  onChange={(event) => setPosition(event.target.value)}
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
                  onClick={() => setWatchlistOnly((current) => !current)}
                  className="research-pill research-pill-watch min-h-11 px-3.5 text-sm"
                >
                  {watchlistOnly ? "★ Watchlist only" : "☆ Watchlist"}
                </button>
              </div>

              <p className="score mt-3 text-xs font-semibold text-muted">
                {searching ? "Searching..." : `${players.length} players shown`}
              </p>

              <ul className="research-list mt-2 max-h-96 overflow-y-auto pr-0.5">
                {players.map((player) => {
                  const isSelected =
                    selected?.externalPlayerId === player.externalPlayerId;
                  return (
                    <li
                      key={player.externalPlayerId}
                      className="research-row"
                      data-selected={isSelected}
                    >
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
                          <span className="policy-chip">
                            {waiverAvailabilityLabel(player.eligibility, data.timeZone)}
                          </span>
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
                        <button
                          type="button"
                          onClick={() => {
                            setSelected(player);
                            setActionError("");
                            setMessage("");
                          }}
                          className={`ui-button min-h-9 px-3.5 py-1.5 text-xs ${
                            isSelected ? "ui-button-secondary border-link" : "ui-button-primary"
                          }`}
                        >
                          {isSelected ? "Selected" : "Select"}
                        </button>
                      </div>
                    </li>
                  );
                })}
                {players.length === 0 && !searching && (
                  <li className="ui-empty text-sm">
                    No players on waivers match the current filter.
                  </li>
                )}
              </ul>

              {selected && (
                <div className="research-callout mt-4 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="ui-eyebrow">Claim Summary</p>
                      <p className="mt-0.5 text-lg font-bold text-ink">
                        Claim {selected.fullName}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        {waiverAvailabilityLabel(selected.eligibility, data.timeZone)}
                      </p>
                    </div>
                    <span className="pos-chip">{selected.position}</span>
                  </div>

                  {/* Roster impact preview */}
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div className="research-stat-tile bg-surface">
                      <p className="ui-eyebrow">Incoming</p>
                      <p className="mt-1 text-sm font-bold text-turf">
                        + {selected.fullName} ({selected.position} · {selected.nflTeam || "FA"})
                      </p>
                    </div>
                    <div className="research-stat-tile bg-surface">
                      <p className="ui-eyebrow">Roster Impact</p>
                      <p className="mt-1 text-sm font-semibold text-ink">
                        {selectedDropSlot
                          ? `− Dropping ${selectedDropSlot.player?.fullName ?? selectedDropSlot.externalPlayerId} (net 0)`
                          : "No drop selected (+1 roster spot)"}
                      </p>
                      {data.waiverType === "FAAB" && (
                        <p className="score mt-0.5 text-xs text-muted">
                          Remaining FAAB if won: $
                          {Math.max(0, data.team.faabBudget - numericBid).toFixed(2)}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="grid gap-3 md:grid-cols-3">
                    {data.waiverType === "FAAB" ? (
                      <label className="text-sm font-medium">
                        FAAB bid
                        <input
                          type="number"
                          min={0}
                          max={data.team.faabBudget}
                          step="0.5"
                          value={bid}
                          onChange={(event) => setBid(event.target.value)}
                          className="ui-input score mt-1"
                        />
                      </label>
                    ) : null}
                    <label className="text-sm font-medium">
                      Claim order (lower runs first)
                      <input
                        type="number"
                        min={1}
                        step="1"
                        value={claimPriority}
                        onChange={(event) => setClaimPriority(event.target.value)}
                        placeholder={String(nextPriority)}
                        className="ui-input score mt-1"
                      />
                    </label>
                    <label className="text-sm font-medium md:col-span-2">
                      Drop player (optional)
                      <select
                        value={dropId}
                        onChange={(event) => setDropId(event.target.value)}
                        className="ui-input mt-1"
                      >
                        <option value="">No drop</option>
                        {roster.map((slot) => (
                          <option
                            key={slot.externalPlayerId}
                            value={slot.externalPlayerId}
                          >
                            {slot.player?.fullName ?? slot.externalPlayerId}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void submitClaim()}
                      disabled={busy}
                      className="ui-button ui-button-primary"
                    >
                      {busy ? "Submitting..." : "Submit claim"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelected(null)}
                      className="ui-button ui-button-secondary"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        <section className="ui-card research-section mb-6">
          <p className="ui-eyebrow">Active Queue</p>
          <h2 className="mt-0.5 mb-4 text-xl font-bold">Your Pending Claims</h2>
          {myPending.length === 0 ? (
            <div className="ui-empty py-6 text-sm">No pending claims.</div>
          ) : (
            <ul className="research-list">
              {myPending.map((claim) => (
                <li key={claim.id} className="research-row">
                  <div className="research-row-main">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-ink">
                        {claim.player?.fullName ?? claim.externalPlayerId}
                      </p>
                      <span className="ui-badge" data-tone="provisional">
                        PENDING
                      </span>
                    </div>
                    <p className="score mt-1 text-xs text-muted">
                      Week {claim.week} &bull;{" "}
                      {data.waiverType === "FAAB"
                        ? `Bid $${(claim.faabBid ?? 0).toFixed(2)} · Order #${claim.priority}`
                        : `Order #${claim.priority}`}
                      {claim.dropPlayer
                        ? ` • dropping ${claim.dropPlayer.fullName}`
                        : ""}
                    </p>
                    {claim.eligibility?.reason && (
                      <p className="mt-1">
                        <span className="policy-chip">
                          {waiverAvailabilityLabel(claim.eligibility, data.timeZone)}
                        </span>
                      </p>
                    )}
                  </div>
                  <div className="research-row-actions">
                    <button
                      type="button"
                      onClick={() => void cancelClaim(claim.id)}
                      disabled={busy}
                      className="ui-button ui-button-secondary min-h-9 px-3 py-1.5 text-xs"
                    >
                      Cancel
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {data.role === "COMMISSIONER" && otherPending.length > 0 && (
          <section className="ui-card research-section mb-6">
            <p className="ui-eyebrow">Commissioner View</p>
            <h2 className="mt-0.5 mb-4 text-xl font-bold">
              League Pending Claims ({otherPending.length})
            </h2>
            <ul className="research-list">
              {otherPending.map((claim) => (
                <li key={claim.id} className="research-row text-sm">
                  <span className="font-semibold">{claim.teamName}</span>
                  <span className="text-muted">
                    &rarr; {claim.player?.fullName ?? claim.externalPlayerId}
                    <span className="score ml-1">
                      {data.waiverType === "FAAB"
                        ? `($${(claim.faabBid ?? 0).toFixed(2)} · #${claim.priority})`
                        : `(#${claim.priority})`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="ui-card research-section">
          <p className="ui-eyebrow">Audit Log</p>
          <h2 className="mt-0.5 mb-4 text-xl font-bold">Recently Processed</h2>
          {data.processedClaims.length === 0 ? (
            <div className="ui-empty py-6 text-sm">
              No claims have been processed yet.
            </div>
          ) : (
            <ul className="research-list">
              {data.processedClaims.map((claim) => (
                <li key={claim.id} className="research-row">
                  <div className="research-row-main">
                    <p className="font-bold text-ink">
                      {claim.player?.fullName ?? claim.externalPlayerId}
                    </p>
                    <p className="score mt-0.5 text-xs text-muted">
                      {claim.teamName} &bull; week {claim.week}
                      {claim.faabBid !== null
                        ? ` • $${claim.faabBid.toFixed(2)}`
                        : ""}
                    </p>
                    {claim.status === "FAILED" && (
                      <p className="mt-1 text-xs font-semibold text-crimson">
                        {claim.failureReason ?? "No reason was recorded for this claim."}
                      </p>
                    )}
                  </div>
                  <span className="ui-badge" data-tone={STATUS_TONE[claim.status]}>
                    {claim.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {compareOpen && (
          <WatchlistCompareDrawer
            entries={watchlist.entries}
            timeZone={data.timeZone}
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
