"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { formatWaiverClear, waiverAvailabilityLabel, type WaiverAvailability } from "@/lib/waivers/display";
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

const STATUS_STYLES: Record<Claim["status"], string> = {
  PENDING: "bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200",
  APPROVED: "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300",
  FAILED: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",
  CANCELLED: "bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400",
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
      <div className="min-h-screen flex items-center justify-center">Loading...</div>
    );
  }

  if (error || !data) {
    return (
      <div className="font-sans min-h-screen w-full">
        <main className="container mx-auto max-w-3xl px-4 py-12 text-center">
          <h1 className="mb-4 text-2xl font-bold">Unable to Load Waivers</h1>
          <p className="mb-4 text-gray-600 dark:text-gray-400">{error}</p>
          <Link
            href={`/leagues/${leagueId}/overview`}
            className="text-orange-600 hover:text-orange-500"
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

  return (
    <div className="font-sans min-h-screen w-full">
      <main className="container mx-auto max-w-5xl px-4 py-8">
        <Link
          href={`/leagues/${leagueId}/overview`}
          className="mb-2 inline-block text-sm text-orange-600 hover:text-orange-500"
        >
          &larr; Back to league
        </Link>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold">Waiver Wire</h1>
            <p className="text-gray-600 dark:text-gray-400">
              Week {data.week} &bull; {data.waiverType.replace("_", " ")} waivers
            </p>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Next scheduled clear: {formatWaiverClear(data.nextClear, data.timeZone)}
            </p>
          </div>
          {data.team && (
            <div className="text-sm text-gray-600 dark:text-gray-400">
              <p className="font-medium text-gray-900 dark:text-gray-100">
                {data.team.name}
              </p>
              {data.waiverType === "FAAB" ? (
                <p>FAAB remaining: ${data.team.faabBudget.toFixed(2)}</p>
              ) : (
                <p>Waiver priority: #{data.team.waiverPriority}</p>
              )}
            </div>
          )}
        </div>

        {(actionError || message) && (
          <div
            className={`mb-4 rounded-md px-3 py-2 text-sm ${
              actionError
                ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200"
                : "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-200"
            }`}
          >
            {actionError || message}
          </div>
        )}

        {data.role === "COMMISSIONER" && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white p-4 shadow-lg dark:bg-gray-800">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Only claims whose deadline has passed can be processed.
            </p>
            <button
              onClick={() => void processWaiversNow()}
              disabled={busy}
              className="rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50"
            >
              {busy ? "Working..." : "Process eligible waivers"}
            </button>
          </div>
        )}

        <section className="mb-6 rounded-lg bg-white p-6 shadow-lg dark:bg-gray-800">
          <h2 className="mb-2 text-xl font-semibold">Claim ordering</h2>
          <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">
            {data.waiverType === "FAAB"
              ? "Highest FAAB bid wins. Ties go to the team with higher waiver priority."
              : "Teams with higher waiver priority (lower number) go first."}
            {" Then lower claim order comes first, followed by earlier submission."}
          </p>
          <ol className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {data.priorityOrder.map((team) => (
              <li key={team.id}>#{team.waiverPriority} {team.name}</li>
            ))}
          </ol>
        </section>

        <section className="mb-6 rounded-lg bg-white p-6 shadow-lg dark:bg-gray-800">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">Submit a Claim</h2>
            <button
              type="button"
              onClick={() => setCompareOpen(true)}
              className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium hover:bg-gray-100 dark:border-gray-600 dark:hover:bg-gray-700"
            >
              Compare Watchlist ({watchlist.entries.length})
            </button>
          </div>
          {!data.team ? (
            <p className="text-gray-600 dark:text-gray-400">
              You do not have a team in this league.
            </p>
          ) : (
            <>
              <div className="grid gap-3 md:grid-cols-[1fr_180px_auto]">
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search players on waivers"
                  className="rounded-md border border-gray-300 px-3 py-2 dark:border-gray-600 dark:bg-gray-700"
                />
                <select
                  value={position}
                  onChange={(event) => setPosition(event.target.value)}
                  className="rounded-md border border-gray-300 px-3 py-2 dark:border-gray-600 dark:bg-gray-700"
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
                  onClick={() => setWatchlistOnly((current) => !current)}
                  className={`rounded-md border px-3 py-2 text-sm font-medium ${
                    watchlistOnly
                      ? "border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-600 dark:bg-amber-900/30 dark:text-amber-200"
                      : "border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                  }`}
                >
                  {watchlistOnly ? "★ Watchlist only" : "☆ Watchlist"}
                </button>
              </div>

              <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
                {searching ? "Searching..." : `${players.length} players shown`}
              </p>
              <ul className="mt-2 max-h-80 divide-y overflow-y-auto dark:divide-gray-700">
                {players.map((player) => (
                  <li
                    key={player.externalPlayerId}
                    className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium">
                          <Link
                            href={`/players/${player.externalPlayerId}`}
                            className="hover:text-orange-600"
                          >
                            {player.fullName}
                          </Link>
                        </p>
                        <InjuryPill status={player.injuryStatus} />
                        <KickoffByeBadge cue={player.cue} />
                      </div>
                      <p className="text-sm text-gray-500 dark:text-gray-400">
                        {player.position} &bull; {player.nflTeam || "FA"}
                      </p>
                      <div className="mt-1">
                        <ProjectionBadge projection={player.projection} />
                      </div>
                      <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-400">
                        {waiverAvailabilityLabel(player.eligibility, data.timeZone)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <WatchlistButton
                        watched={watchlist.isWatched(player.externalPlayerId)}
                        busy={watchlist.busyId === player.externalPlayerId}
                        playerName={player.fullName}
                        onToggle={() => {
                          void watchlist.toggleWatchlist(player.externalPlayerId);
                        }}
                      />
                      <button
                        onClick={() => {
                          setSelected(player);
                          setActionError("");
                          setMessage("");
                        }}
                        className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                          selected?.externalPlayerId === player.externalPlayerId
                            ? "bg-orange-700 text-white"
                            : "bg-orange-600 text-white hover:bg-orange-700"
                        }`}
                      >
                        {selected?.externalPlayerId === player.externalPlayerId
                          ? "Selected"
                          : "Select"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>

              {selected && (
                <div className="mt-4 rounded-md border border-orange-300 bg-orange-50 p-4 dark:border-orange-700 dark:bg-orange-900/20">
                  <p className="font-medium">Claim {selected.fullName}</p>
                  <div className="mt-3 grid gap-3 md:grid-cols-3">
                    {data.waiverType === "FAAB" ? (
                      <label className="text-sm">
                        FAAB bid
                        <input
                          type="number"
                          min={0}
                          max={data.team.faabBudget}
                          step="0.5"
                          value={bid}
                          onChange={(event) => setBid(event.target.value)}
                          className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 dark:border-gray-600 dark:bg-gray-700"
                        />
                      </label>
                    ) : null}
                      <label className="text-sm">
                        Claim order (lower runs first)
                        <input
                          type="number"
                          min={1}
                          step="1"
                          value={claimPriority}
                          onChange={(event) => setClaimPriority(event.target.value)}
                          placeholder={String(nextPriority)}
                          className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 dark:border-gray-600 dark:bg-gray-700"
                        />
                      </label>
                    <label className="text-sm md:col-span-2">
                      Drop player (optional)
                      <select
                        value={dropId}
                        onChange={(event) => setDropId(event.target.value)}
                        className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 dark:border-gray-600 dark:bg-gray-700"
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
                  <div className="mt-3 flex gap-2">
                    <button
                      onClick={() => void submitClaim()}
                      disabled={busy}
                      className="rounded-md bg-orange-600 px-4 py-2 font-medium text-white hover:bg-orange-700 disabled:opacity-50"
                    >
                      {busy ? "Submitting..." : "Submit claim"}
                    </button>
                    <button
                      onClick={() => setSelected(null)}
                      className="rounded-md border border-gray-300 px-4 py-2 dark:border-gray-600"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        <section className="mb-6 rounded-lg bg-white p-6 shadow-lg dark:bg-gray-800">
          <h2 className="mb-4 text-xl font-semibold">Your Pending Claims</h2>
          {myPending.length === 0 ? (
            <p className="text-gray-600 dark:text-gray-400">No pending claims.</p>
          ) : (
            <ul className="divide-y dark:divide-gray-700">
              {myPending.map((claim) => (
                <li
                  key={claim.id}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {claim.player?.fullName ?? claim.externalPlayerId}
                    </p>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      Week {claim.week} &bull;{" "}
                      {data.waiverType === "FAAB"
                        ? `Bid $${(claim.faabBid ?? 0).toFixed(2)} · Order #${claim.priority}`
                        : `Order #${claim.priority}`}
                      {claim.dropPlayer
                        ? ` \u2022 dropping ${claim.dropPlayer.fullName}`
                        : ""}
                    </p>
                    {claim.eligibility?.reason && (
                      <p className="text-sm text-gray-600 dark:text-gray-400">
                        {waiverAvailabilityLabel(claim.eligibility, data.timeZone)}
                      </p>
                    )}
                  </div>
                  <button
                    onClick={() => void cancelClaim(claim.id)}
                    disabled={busy}
                    className="rounded-md border border-gray-300 px-3 py-1.5 text-sm disabled:opacity-50 dark:border-gray-600"
                  >
                    Cancel
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {data.role === "COMMISSIONER" && otherPending.length > 0 && (
          <section className="mb-6 rounded-lg bg-white p-6 shadow-lg dark:bg-gray-800">
            <h2 className="mb-4 text-xl font-semibold">
              League Pending Claims ({otherPending.length})
            </h2>
            <ul className="divide-y dark:divide-gray-700">
              {otherPending.map((claim) => (
                <li key={claim.id} className="py-2 text-sm">
                  <span className="font-medium">{claim.teamName}</span> &rarr;{" "}
                  {claim.player?.fullName ?? claim.externalPlayerId}
                  {data.waiverType === "FAAB"
                    ? ` ($${(claim.faabBid ?? 0).toFixed(2)} · #${claim.priority})`
                    : ` (#${claim.priority})`}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="rounded-lg bg-white p-6 shadow-lg dark:bg-gray-800">
          <h2 className="mb-4 text-xl font-semibold">Recently Processed</h2>
          {data.processedClaims.length === 0 ? (
            <p className="text-gray-600 dark:text-gray-400">
              No claims have been processed yet.
            </p>
          ) : (
            <ul className="divide-y dark:divide-gray-700">
              {data.processedClaims.map((claim) => (
                <li
                  key={claim.id}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {claim.player?.fullName ?? claim.externalPlayerId}
                    </p>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {claim.teamName} &bull; week {claim.week}
                      {claim.faabBid !== null
                        ? ` \u2022 $${claim.faabBid.toFixed(2)}`
                        : ""}
                    </p>
                    {claim.status === "FAILED" && (
                      <p className="text-sm text-red-700 dark:text-red-300">
                        {claim.failureReason ?? "No reason was recorded for this claim."}
                      </p>
                    )}
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[claim.status]}`}
                  >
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
