"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import PlayerDetailPanel from "@/components/draft/PlayerDetailPanel";
import { useLeagueNav } from "@/components/league/LeagueContext";
import WatchlistButton from "@/components/players/WatchlistButton";
import WatchlistCompareDrawer from "@/components/players/WatchlistCompareDrawer";
import {
  InjuryPill,
  KickoffByeBadge,
} from "@/components/players/WeeklyCues";
import { resolveDraftOrder } from "@/lib/draft/order";
import type { DraftLeagueSettings } from "@/lib/draft/types";
import type {
  WeeklyPlayerCue,
  WeeklyProjectionSummary,
} from "@/lib/projections/weekly";
import { useDraftStream } from "@/lib/realtime/useDraftStream";
import { useWatchlist } from "@/lib/watchlist/useWatchlist";

type DraftPlayer = {
  externalPlayerId: string;
  fullName: string;
  position: string | null;
  nflTeam: string | null;
  injuryStatus: string | null;
  drafted?: boolean;
  lastSeason?: {
    totalPoints: number;
    avgPoints: number;
    weeksPlayed: number;
  } | null;
  projected?: {
    totalPoints: number | null;
    avgPoints: number | null;
  } | null;
  cue?: WeeklyPlayerCue | null;
  projection?: WeeklyProjectionSummary | null;
};

type DraftState = {
  league: {
    id: string;
    name: string;
    season: number;
    maxTeams: number;
    settings: DraftLeagueSettings | null;
    teams: Array<{
      id: string;
      name: string;
      user: { id: string; name: string | null; email: string };
    }>;
  } | null;
  member: {
    role: string;
    team: { id: string; name: string } | null;
  } | null;
  draft: {
    id: string;
    status: "SCHEDULED" | "IN_PROGRESS" | "PAUSED" | "COMPLETED";
    draftType: "SNAKE" | "LINEAR";
    scheduledAt: string | null;
    currentRound: number;
    currentPick: number;
    secondsPerPick: number;
    totalRounds: number;
    pickDeadline: string | null;
  } | null;
  order: Array<{
    position: number;
    teamId: string;
    teamName: string;
    ownerName: string;
    autopickEnabled: boolean;
  }>;
  picks: Array<{
    id: string;
    pickNumber: number;
    round: number;
    teamId: string;
    externalPlayerId: string;
    pickedAt: string;
    player: DraftPlayer | null;
    autopick: boolean;
  }>;
  callerTeamId: string | null;
  queue: Array<Pick<DraftPlayer, "externalPlayerId" | "fullName" | "position">>;
  roster: Record<string, Array<{
    externalPlayerId: string;
    position: string;
    slotType: string;
    player: DraftPlayer | null;
  }>>;
  teamRosters: Record<string, Record<string, Array<{
    externalPlayerId: string;
    position: string;
    slotType: string;
    player: DraftPlayer | null;
  }>>>;
  onClock: { teamId: string; teamName: string; ownerName: string } | null;
};

const POSITIONS = ["ALL", "QB", "RB", "WR", "TE", "ST", "DEF"];

const SORT_OPTIONS = [
  { value: "projected", label: "Highest projection" },
  { value: "lastSeason", label: "Last season points" },
  { value: "name", label: "Position / Name" },
];

export default function DraftPage() {
  const params = useParams<{ id: string }>();
  const leagueId = params.id;
  const [state, setState] = useState<DraftState | null>(null);
  const [players, setPlayers] = useState<DraftPlayer[]>([]);
  const [selected, setSelected] = useState<DraftPlayer | null>(null);
  const [position, setPosition] = useState("ALL");
  const [sort, setSort] = useState("projected");
  const [query, setQuery] = useState("");
  const [watchlistOnly, setWatchlistOnly] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const watchlist = useWatchlist(leagueId);
  const [playerPage, setPlayerPage] = useState(1);
  const [playerTotal, setPlayerTotal] = useState(0);
  const [lastSeason, setLastSeason] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [correctionReason, setCorrectionReason] = useState("");
  const { phase, refreshLeague } = useLeagueNav();
  const draftStatus = state?.draft?.status;
  const [error, setError] = useState("");
  const [seconds, setSeconds] = useState(0);
  const expiredDeadline = useRef<string | null>(null);
  const stateRequest = useRef(0);
  const appliedStateRequest = useRef(0);
  const [settings, setSettings] = useState({
    draftType: "SNAKE",
    secondsPerPick: 90,
    totalRounds: 15,
  });

  const fetchState = useCallback(async () => {
    const requestId = ++stateRequest.current;
    try {
      const response = await fetch(`/api/leagues/${leagueId}/draft`, {
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load draft");
      if (requestId < appliedStateRequest.current) return;
      appliedStateRequest.current = requestId;
      setState(data);
      if (data.draft) {
        setSettings({
          draftType: data.draft.draftType,
          secondsPerPick: data.draft.secondsPerPick,
          totalRounds: data.draft.totalRounds,
        });
      }
      setError("");
    } catch (err) {
      if (requestId >= appliedStateRequest.current) {
        setError(err instanceof Error ? err.message : "Unable to load draft");
      }
    } finally {
      setLoading(false);
    }
  }, [leagueId]);

  const { connected } = useDraftStream(leagueId, fetchState);

  useEffect(() => {
    void fetchState();
  }, [fetchState]);

  useEffect(() => {
    if (draftStatus) refreshLeague();
  }, [draftStatus, refreshLeague]);

  const fetchPlayers = useCallback(async (page = 1, append = false) => {
    if (!state?.draft?.status || state.draft.status === "COMPLETED") return;
    const search = new URLSearchParams({
      q: query,
      position: position === "ALL" ? "" : position,
      sort,
      limit: "60",
      page: String(page),
      ...(watchlistOnly ? { watchlistOnly: "1" } : {}),
    });
    const response = await fetch(
      `/api/leagues/${leagueId}/draft/players?${search.toString()}`,
      { cache: "no-store" },
    );
    const data = await response.json();
    if (response.ok) {
      setPlayers((current) => (append ? [...current, ...data.players] : data.players));
      setPlayerTotal(data.total);
      setLastSeason(data.season);
    }
  }, [leagueId, position, query, sort, state?.draft?.status, watchlistOnly]);

  useEffect(() => {
    setPlayerPage(1);
    void fetchPlayers(1);
  }, [fetchPlayers]);

  useEffect(() => {
    const tick = () => {
      const deadline = state?.draft?.pickDeadline;
      const remaining = deadline
        ? Math.max(0, Math.ceil((new Date(deadline).getTime() - Date.now()) / 1000))
        : 0;
      setSeconds(remaining);
      if (
        remaining === 0 &&
        deadline &&
        state?.draft?.status === "IN_PROGRESS" &&
        expiredDeadline.current !== deadline
      ) {
        expiredDeadline.current = deadline;
        void fetchState();
      }
    };
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [fetchState, state?.draft?.pickDeadline, state?.draft?.status]);

  const request = async (method: "POST" | "PATCH", path: string, body: unknown) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Draft action failed");
      await fetchState();
      return data;
    } catch (err) {
      await fetchState();
      setError(err instanceof Error ? err.message : "Draft action failed");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const createDraft = () =>
    request("POST", `/api/leagues/${leagueId}/draft`, settings);
  const updateSettings = () =>
    request("PATCH", `/api/leagues/${leagueId}/draft`, {
      action: "update-settings",
      ...settings,
    });
  const draftAction = (action: string) =>
    request("PATCH", `/api/leagues/${leagueId}/draft`, { action });
  const updatePickClock = () =>
    request("PATCH", `/api/leagues/${leagueId}/draft`, {
      action: "update-settings",
      secondsPerPick: settings.secondsPerPick,
    });

  const myOrderEntry = state?.order.find(
    (entry) => entry.teamId === state?.callerTeamId,
  );
  const toggleAutopick = () =>
    request("PATCH", `/api/leagues/${leagueId}/draft`, {
      action: "set-autopick",
      enabled: !myOrderEntry?.autopickEnabled,
    });
  const changeQueue = (action: "add" | "remove" | "up" | "down", externalPlayerId: string) =>
    request("PATCH", `/api/leagues/${leagueId}/draft/queue`, { action, externalPlayerId });

  const makePick = async () => {
    if (!selected || !state?.draft) return;
    const result = await request(
      "POST",
      `/api/leagues/${leagueId}/draft/picks`,
      { externalPlayerId: selected.externalPlayerId, expectedPick: state.draft.currentPick },
    );
    if (result) {
      setSelected(null);
      await fetchPlayers(1);
    }
  };

  const allPicks = useMemo(() => {
    const draft = state?.draft;
    const order = state?.order ?? [];
    if (!draft || order.length === 0) return [];
    const teamsByPosition = new Map(order.map((entry) => [entry.position, entry]));
    const picksByNumber = new Map(state.picks.map((pick) => [pick.pickNumber, pick]));
    return Array.from({ length: draft.totalRounds * order.length }, (_, index) => {
      const pickNumber = index + 1;
      const resolution = resolveDraftOrder(pickNumber, order.length, draft.draftType);
      return {
        pickNumber,
        round: resolution.round,
        pickInRound: resolution.pickInRound,
        team: teamsByPosition.get(resolution.orderPosition) ?? null,
        pick: picksByNumber.get(pickNumber) ?? null,
      };
    });
  }, [state?.draft, state?.order, state?.picks]);

  const currentPickRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    currentPickRef.current?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [state?.draft?.currentPick, allPicks.length]);

  const isCommissioner = state?.member?.role === "COMMISSIONER";
  const draftedIds = useMemo(
    () => new Set(state?.picks.map((pick) => pick.externalPlayerId)),
    [state?.picks],
  );
  const isYourTurn =
    state?.draft?.status === "IN_PROGRESS" &&
    !!state?.callerTeamId &&
    !!state.onClock &&
    state.callerTeamId === state.onClock.teamId;
  const rosterRows = useMemo(() => {
    const settingsData = state?.league?.settings;
    if (!settingsData) return [];
    const rows: Array<{ label: string; key: string }> = [];
    for (let i = 0; i < settingsData.qbSlots; i += 1) rows.push({ label: "QB", key: "QB" });
    for (let i = 0; i < settingsData.rbSlots; i += 1) rows.push({ label: "RB", key: "RB" });
    for (let i = 0; i < settingsData.wrSlots; i += 1) rows.push({ label: "WR", key: "WR" });
    for (let i = 0; i < settingsData.teSlots; i += 1) rows.push({ label: "TE", key: "TE" });
    for (let i = 0; i < (settingsData.flexSlots ?? 0); i += 1) rows.push({ label: "FLEX", key: "FLEX" });
    for (let i = 0; i < (settingsData.stSlots ?? 0); i += 1) rows.push({ label: "ST", key: "ST" });
    for (let i = 0; i < (settingsData.defSlots ?? 0); i += 1) rows.push({ label: "DEF", key: "DEF" });
    for (let i = 0; i < (settingsData.benchSize ?? 0); i += 1) rows.push({ label: "BENCH", key: "BENCH" });
    for (let i = 0; i < (settingsData.irSlots ?? 0); i += 1) rows.push({ label: "IR", key: "IR" });
    return rows;
  }, [state?.league?.settings]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted">
        Loading draft room...
      </div>
    );
  }
  if (!state?.league || !state.member) {
    return (
      <div className="min-h-screen">
        <main className="mx-auto max-w-4xl px-4 py-12 text-center">
          <h1 className="text-2xl font-bold">Unable to load draft room</h1>
          <p className="mt-3 text-muted">{error || "You may not belong to this league."}</p>
        </main>
      </div>
    );
  }
  const fallbackLastSeason = state.league.season - 1;
  const availableCount = players.filter((player) => !draftedIds.has(player.externalPlayerId)).length;

  return (
    <div className="research-page min-h-screen font-sans">
      <main className="mx-auto max-w-7xl px-4 py-6 sm:py-8">
        <header className="gameday-heading">
          <div>
            <Link
              href={`/leagues/${leagueId}/overview`}
              className="text-sm font-semibold text-link hover:underline"
            >
              &larr; Back to {state.league.name}
            </Link>
            <p className="ui-eyebrow mt-3">Live Draft · Season {state.league.season}</p>
            <h1 className="mt-1 text-3xl font-bold text-ink">Draft Room</h1>
          </div>
          <div className="research-meta-strip">
            <span className="ui-badge" data-tone={connected ? "final" : "scheduled"}>
              <span className="score-status-mark" aria-hidden="true" />
              {connected ? "Live updates connected" : "Polling for updates"}
            </span>
            <Link
              href={`/leagues/${leagueId}/draft/mock`}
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

        {error && (
          <div role="alert" className="research-callout-danger mb-5">
            {error}
          </div>
        )}

        {isCommissioner && state.draft && state.picks.length > 0 && (phase === "PRESEASON" || phase === "DRAFTING") && (
          <form
            className="ui-card research-section mb-6 space-y-3 border-l-4 border-l-primary"
            onSubmit={async (event) => {
              event.preventDefault();
              const pick = state.picks.at(-1);
              if (!state.draft || !pick) return;
              const result = await request("PATCH", `/api/leagues/${leagueId}/draft/picks`, {
                draftId: state.draft.id,
                expectedPickId: pick.id,
                reason: correctionReason,
              });
              if (result) {
                setCorrectionReason("");
                setSelected(null);
                await fetchPlayers(1);
              }
            }}
          >
            <div>
              <p className="ui-eyebrow">Commissioner Control</p>
              <h2 className="mt-0.5 text-lg font-bold">Correct the latest pick</h2>
            </div>
            <p className="text-sm text-muted">
              Undo pick #{state.picks.at(-1)?.pickNumber} ({state.picks.at(-1)?.player?.fullName ?? state.picks.at(-1)?.externalPlayerId}). The draft pauses and returns to that turn. Resume it when the team is ready to pick again.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <label className="block flex-1 text-sm font-medium text-ink">
                Reason (shown in league activity)
                <input
                  className="ui-input mt-1 block"
                  required
                  maxLength={500}
                  value={correctionReason}
                  onChange={(event) => setCorrectionReason(event.target.value)}
                />
              </label>
              <button
                disabled={busy || !correctionReason.trim()}
                className="ui-button ui-button-secondary shrink-0"
              >
                Undo latest pick
              </button>
            </div>
          </form>
        )}

        {(!state.draft || state.draft.status === "SCHEDULED") && (
          <Lobby
            state={state}
            settings={settings}
            setSettings={setSettings}
            isCommissioner={isCommissioner}
            busy={busy}
            createDraft={createDraft}
            updateSettings={updateSettings}
            draftAction={draftAction}
          />
        )}

        {state.draft?.status === "COMPLETED" && (
          <CompletedBoard state={state} />
        )}

        {state.draft && state.draft.status !== "COMPLETED" && (
          <div className="mt-6 space-y-6">
            {state.draft.status === "PAUSED" && (
              <div className="research-callout">
                <div className="font-bold">Draft paused</div>
                <div className="mt-0.5 text-sm text-muted">
                  Pick actions are disabled until the commissioner resumes the draft.
                </div>
              </div>
            )}

            {state.draft.status !== "SCHEDULED" && (
              <section className="draft-clock-banner space-y-4">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex min-w-0 items-center gap-4">
                    <div
                      className="draft-timer score shrink-0"
                      data-urgent={seconds > 0 && seconds <= 15}
                    >
                      {seconds}s
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary">
                          {isYourTurn ? "Your turn · On the clock" : "On the clock"}
                        </p>
                        {state.order.find((entry) => entry.teamId === state.onClock?.teamId)?.autopickEnabled && (
                          <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-bold uppercase text-ink">
                            Auto
                          </span>
                        )}
                      </div>
                      <h2 className="mt-0.5 truncate text-xl font-bold text-surface sm:text-2xl">
                        {state.onClock?.teamName || "Waiting"}
                      </h2>
                      <p className="score text-xs text-inverse-muted">
                        Round {state.draft.currentRound} · Pick {state.draft.currentPick}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      disabled={!isYourTurn || !selected || draftedIds.has(selected.externalPlayerId) || busy}
                      onClick={makePick}
                      className="ui-button ui-button-primary flex-1 sm:flex-none"
                    >
                      {isYourTurn
                        ? selected
                          ? `Draft ${selected.fullName}`
                          : "Select a player"
                        : "Waiting for your turn"}
                    </button>
                    {myOrderEntry && (
                      <button
                        disabled={busy}
                        onClick={() => void toggleAutopick()}
                        data-active={myOrderEntry.autopickEnabled}
                        className="draft-inverse-btn"
                      >
                        Autopick: {myOrderEntry.autopickEnabled ? "On" : "Off"}
                      </button>
                    )}
                    {isCommissioner && (
                      <button
                        disabled={busy}
                        onClick={() => setSettingsOpen(true)}
                        className="draft-inverse-btn"
                      >
                        Settings
                      </button>
                    )}
                  </div>
                </div>

                <div className="draft-board-strip" aria-label="Draft board">
                  {allPicks.map((entry) => {
                    const isCurrent = !entry.pick && entry.pickNumber === state.draft?.currentPick;
                    const isMyUpcoming =
                      !entry.pick && !isCurrent && entry.team?.teamId === state.callerTeamId;
                    const tileState = isCurrent
                      ? "current"
                      : isMyUpcoming
                        ? "mine"
                        : entry.pick
                          ? "picked"
                          : "open";
                    return (
                      <Fragment key={entry.pickNumber}>
                        {entry.pickInRound === 1 && (
                          <div className="draft-round-tag">
                            <span>Round {entry.round}</span>
                          </div>
                        )}
                        <div
                          ref={isCurrent ? currentPickRef : undefined}
                          className="draft-pick-tile"
                          data-state={tileState}
                        >
                          <div className="score flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-inverse-muted">
                            <span>R{entry.round} · P{entry.pickInRound}</span>
                            <span>#{entry.pickNumber}</span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-surface">
                            <span className="truncate">{entry.team?.teamName ?? "TBD"}</span>
                            {entry.team?.autopickEnabled && !entry.pick && (
                              <span className="shrink-0 rounded bg-primary px-1 text-[9px] font-bold uppercase text-ink">
                                Auto
                              </span>
                            )}
                          </div>
                          <div
                            className={`mt-0.5 truncate text-xs ${
                              entry.pick || isCurrent
                                ? "font-semibold text-primary"
                                : "text-inverse-muted"
                            }`}
                          >
                            {entry.pick
                              ? `${entry.pick.player?.fullName ?? entry.pick.externalPlayerId}${entry.pick.autopick ? " (Auto)" : ""}`
                              : isCurrent
                                ? "On the clock"
                                : isMyUpcoming
                                  ? "Your pick"
                                  : "—"}
                          </div>
                        </div>
                      </Fragment>
                    );
                  })}
                </div>
              </section>
            )}

            {settingsOpen && isCommissioner && (
              <div
                className="ui-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
                role="dialog"
                aria-modal="true"
                aria-labelledby="draft-settings-title"
                onClick={() => setSettingsOpen(false)}
              >
                <div
                  className="ui-modal w-full max-w-sm p-6"
                  onClick={(event) => event.stopPropagation()}
                >
                  <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
                    <h2 id="draft-settings-title" className="text-lg font-bold">
                      Draft settings
                    </h2>
                    <button
                      onClick={() => setSettingsOpen(false)}
                      aria-label="Close settings"
                      className="ui-button ui-button-secondary min-h-9 px-3 py-1 text-xs"
                    >
                      Close
                    </button>
                  </div>
                  <label className="mt-4 block text-sm font-medium">
                    Seconds per pick
                    <input
                      type="number"
                      min={5}
                      max={3600}
                      value={settings.secondsPerPick}
                      onChange={(event) =>
                        setSettings({ ...settings, secondsPerPick: Number(event.target.value) })
                      }
                      className="ui-input mt-1"
                    />
                  </label>
                  <p className="mt-1 text-xs text-muted">Applies from the next pick onward.</p>
                  <button
                    disabled={busy}
                    onClick={() => void updatePickClock()}
                    className="ui-button ui-button-primary mt-3 w-full"
                  >
                    Save pick clock
                  </button>
                  <div className="mt-5 border-t border-line pt-4">
                    {state.draft.status === "IN_PROGRESS" ? (
                      <button
                        disabled={busy}
                        onClick={() => void draftAction("pause")}
                        className="ui-button ui-button-secondary w-full"
                      >
                        Pause draft
                      </button>
                    ) : (
                      <button
                        disabled={busy}
                        onClick={() => void draftAction("resume")}
                        className="ui-button ui-button-primary w-full"
                      >
                        Resume draft
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="grid gap-6 lg:grid-cols-12">
              <section className="ui-card research-section min-w-0 lg:col-span-8">
                <div className="research-section-head">
                  <div>
                    <p className="ui-eyebrow">Player Board</p>
                    <h2 className="mt-0.5 text-xl font-bold">Available players</h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <Link
                      href={`/leagues/${leagueId}/draft/rankings`}
                      className="text-xs font-bold text-link hover:underline"
                    >
                      View {lastSeason ?? state.league.season - 1} rankings &rarr;
                    </Link>
                    <span className="score policy-chip">{availableCount} shown</span>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Search players"
                      className="ui-input flex-1"
                    />
                    <label className="flex items-center gap-2 text-xs font-semibold text-muted sm:shrink-0">
                      <span>Sort</span>
                      <select
                        value={sort}
                        onChange={(event) => setSort(event.target.value)}
                        className="ui-input w-auto min-w-40 text-xs font-semibold"
                      >
                        {SORT_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="research-pill-group">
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

                <div className="research-list mt-4 max-h-[600px] overflow-y-auto pr-0.5">
                  {players.map((player) => {
                    const drafted = draftedIds.has(player.externalPlayerId);
                    const queued = state.queue.some(
                      (entry) => entry.externalPlayerId === player.externalPlayerId,
                    );
                    const isSelected = selected?.externalPlayerId === player.externalPlayerId;
                    return (
                      <div
                        key={player.externalPlayerId}
                        className="research-row"
                        data-selected={isSelected && !drafted}
                        data-drafted={drafted}
                      >
                        <button
                          type="button"
                          disabled={drafted}
                          onClick={() => setSelected(player)}
                          className="research-row-main flex items-center justify-between gap-3 text-left"
                        >
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="research-row-name">{player.fullName}</span>
                              <span className="pos-chip">{player.position ?? "—"}</span>
                              <span className="text-xs font-semibold text-muted">
                                {player.nflTeam || "FA"}
                              </span>
                              <InjuryPill status={player.injuryStatus} />
                              <KickoffByeBadge cue={player.cue} />
                            </span>
                            <span className="score mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
                              <span>
                                {player.lastSeason
                                  ? `${player.lastSeason.totalPoints.toFixed(2)} pts · ${player.lastSeason.avgPoints.toFixed(2)} avg`
                                  : `No ${lastSeason ?? fallbackLastSeason} data`}
                              </span>
                              <span className="font-semibold text-link">
                                {player.projected?.totalPoints == null
                                  ? "— proj"
                                  : `${player.projected.totalPoints.toFixed(2)} proj`}
                              </span>
                            </span>
                          </span>
                        </button>

                        <div className="research-row-actions">
                          <WatchlistButton
                            watched={watchlist.isWatched(player.externalPlayerId)}
                            busy={watchlist.busyId === player.externalPlayerId}
                            playerName={player.fullName}
                            compact
                            onToggle={() => {
                              void watchlist.toggleWatchlist(player.externalPlayerId);
                            }}
                          />
                          {myOrderEntry && !drafted && (
                            <button
                              type="button"
                              disabled={busy || queued}
                              aria-label={`Add ${player.fullName} to queue`}
                              onClick={() => void changeQueue("add", player.externalPlayerId)}
                              className="research-pill disabled:opacity-50"
                            >
                              {queued ? "Queued" : "+ Queue"}
                            </button>
                          )}
                          <Link
                            href={`/players/${player.externalPlayerId}`}
                            aria-label={`View ${player.fullName} profile`}
                            className="text-xs font-bold text-link hover:underline"
                          >
                            Profile
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                  {players.length === 0 && (
                    <div className="ui-empty text-sm">
                      No available players match the current filter.
                    </div>
                  )}
                </div>

                {players.length < playerTotal && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextPage = playerPage + 1;
                      setPlayerPage(nextPage);
                      void fetchPlayers(nextPage, true);
                    }}
                    className="ui-button ui-button-secondary mt-4 w-full"
                  >
                    Load more
                  </button>
                )}
              </section>

              <section className="min-w-0 space-y-6 lg:col-span-4">
                <PlayerDetailPanel
                  player={selected}
                  watched={selected ? watchlist.isWatched(selected.externalPlayerId) : false}
                  watchlistBusy={selected ? watchlist.busyId === selected.externalPlayerId : false}
                  onToggleWatchlist={(externalPlayerId) => {
                    void watchlist.toggleWatchlist(externalPlayerId);
                  }}
                />

                {myOrderEntry && (
                  <div className="ui-card research-section">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="ui-eyebrow">Persistent Queue</p>
                        <h2 className="mt-0.5 text-lg font-bold">Your draft queue</h2>
                      </div>
                      <span className="score policy-chip">{state.queue.length}</span>
                    </div>
                    <p className="mt-1.5 text-xs text-muted">
                      Autopick takes the first available player in your queue, then uses the rankings.
                    </p>
                    {state.queue.length === 0 ? (
                      <div className="ui-empty mt-3 py-5 text-xs">
                        Add players to set your pick order.
                      </div>
                    ) : (
                      <ol className="mt-3 space-y-2">
                        {state.queue.map((player, index) => (
                          <li
                            key={player.externalPlayerId}
                            className="flex items-center justify-between gap-2 rounded border border-line bg-subtle/40 px-3 py-2 text-sm"
                          >
                            <span className="min-w-0 truncate font-medium">
                              <span className="score mr-1.5 text-xs font-bold text-muted">
                                {index + 1}.
                              </span>
                              {player.fullName}{" "}
                              <span className="pos-chip ml-1">{player.position ?? "—"}</span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy || index === 0}
                                aria-label={`Move ${player.fullName} up`}
                                onClick={() => void changeQueue("up", player.externalPlayerId)}
                                className="rounded border border-line bg-surface px-1.5 py-0.5 text-xs font-bold text-link disabled:opacity-30"
                              >
                                &uarr;
                              </button>
                              <button
                                type="button"
                                disabled={busy || index === state.queue.length - 1}
                                aria-label={`Move ${player.fullName} down`}
                                onClick={() => void changeQueue("down", player.externalPlayerId)}
                                className="rounded border border-line bg-surface px-1.5 py-0.5 text-xs font-bold text-link disabled:opacity-30"
                              >
                                &darr;
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                aria-label={`Remove ${player.fullName} from queue`}
                                onClick={() => void changeQueue("remove", player.externalPlayerId)}
                                className="text-xs font-bold text-crimson hover:underline disabled:opacity-30"
                              >
                                Remove
                              </button>
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}

                {state.draft.status !== "SCHEDULED" && (
                  <div className="ui-card research-section">
                    <p className="ui-eyebrow">Lineup Tracker</p>
                    <h2 className="mt-0.5 mb-3 text-lg font-bold">Your roster</h2>
                    <div className="space-y-1.5">
                      {rosterRows.map((row, index) => {
                        const slotIndex = rosterRows
                          .slice(0, index)
                          .filter((item) => item.key === row.key).length;
                        const player = state.roster[row.key]?.[slotIndex]?.player;
                        return (
                          <div
                            key={`${row.label}-${index}`}
                            className="flex items-center justify-between gap-2 rounded border border-line bg-surface px-3 py-2 text-sm"
                          >
                            <span className="pos-chip w-14">{row.label}</span>
                            <span className={`min-w-0 truncate ${player ? "font-semibold text-ink" : "text-muted"}`}>
                              {player ? (
                                <Link
                                  href={`/players/${player.externalPlayerId}`}
                                  className="hover:text-link hover:underline"
                                >
                                  {player.fullName}
                                </Link>
                              ) : (
                                "Empty slot"
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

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

function Lobby({
  state,
  settings,
  setSettings,
  isCommissioner,
  busy,
  createDraft,
  updateSettings,
  draftAction,
}: {
  state: DraftState;
  settings: { draftType: string; secondsPerPick: number; totalRounds: number };
  setSettings: (value: { draftType: string; secondsPerPick: number; totalRounds: number }) => void;
  isCommissioner: boolean;
  busy: boolean;
  createDraft: () => Promise<unknown>;
  updateSettings: () => Promise<unknown>;
  draftAction: (action: string) => Promise<unknown>;
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <section className="ui-card research-section lg:col-span-2">
        <p className="ui-eyebrow">Draft Order</p>
        <h2 className="mt-1 text-xl font-bold">Draft lobby</h2>
        <p className="mt-1 text-sm text-muted">
          {state.draft
            ? "The commissioner is preparing the draft order."
            : "No draft has been created yet."}
        </p>
        <div className="mt-5 space-y-2">
          {state.order.length === 0 && (
            <div className="ui-empty text-sm">
              Draft order will appear here after creation.
            </div>
          )}
          {state.order.map((entry) => (
            <div
              key={entry.teamId}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-surface px-4 py-3"
            >
              <span className="font-bold text-ink">
                <span className="score mr-2 text-link">#{entry.position}</span>
                {entry.teamName}
              </span>
              <span className="text-sm text-muted">{entry.ownerName}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="ui-card research-section border-t-4 border-t-primary">
        <p className="ui-eyebrow">Configuration</p>
        <h2 className="mt-1 text-xl font-bold">Draft settings</h2>
        <div className="mt-4 space-y-4 text-sm">
          <label className="block font-medium">
            Type
            <select
              disabled={!isCommissioner || state.draft?.status !== "SCHEDULED"}
              value={settings.draftType}
              onChange={(event) => setSettings({ ...settings, draftType: event.target.value })}
              className="ui-input mt-1"
            >
              <option value="SNAKE">Snake</option>
              <option value="LINEAR">Linear</option>
            </select>
          </label>
          <label className="block font-medium">
            Seconds per pick
            <input
              disabled={!isCommissioner || state.draft?.status !== "SCHEDULED"}
              type="number"
              min={5}
              value={settings.secondsPerPick}
              onChange={(event) =>
                setSettings({ ...settings, secondsPerPick: Number(event.target.value) })
              }
              className="ui-input mt-1"
            />
          </label>
          <label className="block font-medium">
            Rounds
            <input
              disabled={!isCommissioner || state.draft?.status !== "SCHEDULED"}
              type="number"
              min={1}
              value={settings.totalRounds}
              onChange={(event) =>
                setSettings({ ...settings, totalRounds: Number(event.target.value) })
              }
              className="ui-input mt-1"
            />
          </label>
        </div>

        {isCommissioner ? (
          <div className="mt-5 space-y-2">
            {!state.draft ? (
              <button
                disabled={busy}
                onClick={() => void createDraft()}
                className="ui-button ui-button-primary w-full"
              >
                Create draft
              </button>
            ) : (
              <>
                <button
                  disabled={busy}
                  onClick={() => void updateSettings()}
                  className="ui-button ui-button-secondary w-full"
                >
                  Save settings
                </button>
                <button
                  disabled={busy}
                  onClick={() => void draftAction("randomize-order")}
                  className="ui-button ui-button-secondary w-full"
                >
                  Randomize order
                </button>
                <button
                  disabled={busy || state.order.length !== state.league?.teams.length}
                  onClick={() => void draftAction("start")}
                  className="ui-button ui-button-primary w-full"
                >
                  Start draft
                </button>
              </>
            )}
          </div>
        ) : (
          <p className="mt-5 rounded border border-line bg-subtle/60 p-3 text-sm text-muted">
            Waiting for the commissioner.
          </p>
        )}
      </section>
    </div>
  );
}

function CompletedBoard({ state }: { state: DraftState }) {
  return (
    <div className="space-y-6">
      <section className="ui-card research-section border-t-4 border-t-primary">
        <p className="ui-eyebrow">Completed Draft</p>
        <h2 className="mt-1 text-xl font-bold">Draft recap</h2>
        <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {state.picks.map((pick) => (
            <div key={pick.id} className="research-stat-tile text-sm">
              <div className="score text-xs font-semibold text-muted">
                Round {pick.round} · Pick {pick.pickNumber}
              </div>
              <div className="mt-1 font-bold">
                {pick.player ? (
                  <Link
                    href={`/players/${pick.externalPlayerId}`}
                    className="hover:text-link hover:underline"
                  >
                    {pick.player.fullName}
                  </Link>
                ) : (
                  pick.externalPlayerId
                )}
                {pick.autopick ? " (Auto)" : ""}
              </div>
              <div className="mt-0.5 text-xs text-muted">
                {state.order.find((entry) => entry.teamId === pick.teamId)?.teamName}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="ui-card research-section">
        <p className="ui-eyebrow">League Teams</p>
        <h2 className="mt-1 text-xl font-bold">Resulting rosters</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {state.league?.teams.map((team) => {
            const roster = state.teamRosters[team.id] || {};
            const players = Object.values(roster).flat();
            return (
              <div key={team.id} className="research-stat-tile">
                <h3 className="font-bold text-ink">{team.name}</h3>
                <p className="mb-2 text-xs text-muted">{team.user.name || team.user.email}</p>
                <ul className="space-y-1 text-sm">
                  {players.map((slot) => (
                    <li key={slot.externalPlayerId} className="flex items-center justify-between gap-2">
                      {slot.player ? (
                        <Link
                          href={`/players/${slot.externalPlayerId}`}
                          className="truncate font-medium hover:text-link hover:underline"
                        >
                          {slot.player.fullName}
                        </Link>
                      ) : (
                        <span>{slot.externalPlayerId}</span>
                      )}
                      <span className="pos-chip">{slot.position}</span>
                    </li>
                  ))}
                  {players.length === 0 && <li className="text-muted">No players</li>}
                </ul>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
