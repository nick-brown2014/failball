"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

interface Team {
  id: string;
  name: string;
  user: { id: string; name: string | null; email: string };
}

interface RosterSlot {
  externalPlayerId: string;
  position: string;
  player: { fullName: string } | null;
}

interface CounterTrade {
  id: string;
  proposingTeamId: string;
  receivingTeamId: string;
  proposingTeam: { name: string };
  receivingTeam: { name: string };
  players: {
    teamId: string;
    externalPlayerId: string;
    playerName: string;
  }[];
}

interface TradeListResponse {
  trades: CounterTrade[];
}

async function loadRoster(leagueId: string, teamId: string) {
  const response = await fetch(`/api/leagues/${leagueId}/teams/${teamId}/roster`);
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(
      `${payload.error || "Unable to load roster"} (${payload.code || "INTERNAL_ERROR"})`,
    );
  }
  return payload.roster.slots as RosterSlot[];
}

export default function NewTradePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const counterTradeId = searchParams.get("counterTradeId");
  const [teams, setTeams] = useState<Team[]>([]);
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState("");
  const [proposingTeamId, setProposingTeamId] = useState("");
  const [receivingTeamId, setReceivingTeamId] = useState("");
  const [sendRoster, setSendRoster] = useState<RosterSlot[]>([]);
  const [receiveRoster, setReceiveRoster] = useState<RosterSlot[]>([]);
  const [sendIds, setSendIds] = useState<string[]>([]);
  const [receiveIds, setReceiveIds] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [counterTrade, setCounterTrade] = useState<CounterTrade | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const leagueResponse = await fetch(`/api/leagues/${params.id}`);
        const leaguePayload = await leagueResponse.json();
        if (!leagueResponse.ok) {
          throw new Error(leaguePayload.error || "Unable to load league");
        }
        if (cancelled) return;
        setTeams(leaguePayload.league.teams);
        setUserId(leaguePayload.userId);
        setRole(leaguePayload.role);

        if (counterTradeId) {
          const tradesResponse = await fetch(`/api/leagues/${params.id}/trades`, {
            cache: "no-store",
          });
          const tradesPayload = (await tradesResponse.json()) as TradeListResponse & {
            error?: string;
            code?: string;
          };
          if (!tradesResponse.ok) {
            throw new Error(
              `${tradesPayload.error || "Unable to load trade"} (${tradesPayload.code || "INTERNAL_ERROR"})`,
            );
          }
          const originalTrade = tradesPayload.trades.find(
            (trade) => trade.id === counterTradeId,
          );
          if (!originalTrade) {
            throw new Error("The trade to counter could not be found");
          }
          setCounterTrade(originalTrade);
          setProposingTeamId(originalTrade.receivingTeamId);
          setReceivingTeamId(originalTrade.proposingTeamId);
        } else {
          setCounterTrade(null);
          const own = leaguePayload.league.teams.find(
            (team: Team) => team.user.id === leaguePayload.userId,
          );
          if (own) setProposingTeamId(own.id);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to load trade");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [counterTradeId, params.id]);

  useEffect(() => {
    setSendRoster([]);
    setSendIds([]);
    if (!proposingTeamId) return;
    void loadRoster(params.id, proposingTeamId)
      .then(setSendRoster)
      .catch((err: Error) => setError(err.message));
  }, [params.id, proposingTeamId]);

  useEffect(() => {
    setReceiveRoster([]);
    setReceiveIds([]);
    if (!receivingTeamId) return;
    void loadRoster(params.id, receivingTeamId)
      .then(setReceiveRoster)
      .catch((err: Error) => setError(err.message));
  }, [params.id, receivingTeamId]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const endpoint = counterTradeId
        ? `/api/leagues/${params.id}/trades/${counterTradeId}`
        : `/api/leagues/${params.id}/trades`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(counterTradeId ? { action: "counter" } : { proposingTeamId }),
          ...(!counterTradeId ? { receivingTeamId } : {}),
          sendPlayerIds: sendIds,
          receivePlayerIds: receiveIds,
          notes: notes.trim() || undefined,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(
          `${payload.error || "Unable to submit trade"} (${payload.code || "INTERNAL_ERROR"})`,
        );
      }
      router.push(`/leagues/${params.id}/trades`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit trade");
    } finally {
      setSaving(false);
    }
  };

  const updateSelection = (
    event: React.ChangeEvent<HTMLSelectElement>,
    setter: (ids: string[]) => void,
  ) => setter(Array.from(event.target.selectedOptions, (option) => option.value));

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted">
        Loading...
      </div>
    );
  }

  const proposingTeam = teams.find((team) => team.id === proposingTeamId);
  const receivingTeam = teams.find((team) => team.id === receivingTeamId);
  const selectedSend = sendRoster.filter((slot) => sendIds.includes(slot.externalPlayerId));
  const selectedReceive = receiveRoster.filter((slot) =>
    receiveIds.includes(slot.externalPlayerId),
  );
  const proposerNetDelta = selectedReceive.length - selectedSend.length;
  const receiverNetDelta = selectedSend.length - selectedReceive.length;

  return (
    <div className="research-page min-h-screen font-sans">
      <main className="mx-auto max-w-4xl px-4 py-6 sm:py-8">
        <header className="gameday-heading">
          <div>
            <Link
              href={`/leagues/${params.id}/trades`}
              className="text-sm font-semibold text-link hover:underline"
            >
              &larr; Back to trades
            </Link>
            <p className="ui-eyebrow mt-3">Trade Builder</p>
            <h1 className="mt-1 text-3xl font-bold text-ink">
              {counterTradeId ? "Counter a trade" : "Propose a trade"}
            </h1>
            <p className="mt-1 text-sm text-muted">
              {counterTradeId
                ? "Build a new offer using the rosters below."
                : "Select one or more players on each side."}
            </p>
          </div>
        </header>

        {error && (
          <div role="alert" className="research-callout-danger mb-5">
            {error}
          </div>
        )}

        <form onSubmit={submit} className="ui-card research-section space-y-5">
          {role === "COMMISSIONER" && (
            <label className="block text-sm font-medium text-ink">
              Proposing team
              <select
                value={proposingTeamId}
                onChange={(event) => {
                  setProposingTeamId(event.target.value);
                  setReceivingTeamId("");
                  setReceiveRoster([]);
                  setReceiveIds([]);
                }}
                disabled={!!counterTradeId}
                className="ui-input mt-1 block disabled:opacity-60"
              >
                <option value="">Choose a team</option>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {counterTradeId && counterTrade && (
            <div className="research-callout text-sm">
              <p className="font-bold">Countering {counterTrade.proposingTeam.name}</p>
              <p className="mt-1 text-muted">
                Your counter offer sends players from {counterTrade.receivingTeam.name} and
                receives players from {counterTrade.proposingTeam.name}.
              </p>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {[counterTrade.proposingTeamId, counterTrade.receivingTeamId].map((teamId) => {
                  const team =
                    teamId === counterTrade.proposingTeamId
                      ? counterTrade.proposingTeam
                      : counterTrade.receivingTeam;
                  const players = counterTrade.players.filter(
                    (player) => player.teamId === teamId,
                  );
                  return (
                    <div key={teamId} className="research-stat-tile bg-surface">
                      <p className="ui-eyebrow">{team.name} offered</p>
                      <p className="mt-1 font-medium">
                        {players.length === 0
                          ? "No players"
                          : players.map((player, index) => (
                              <span key={player.externalPlayerId}>
                                {index > 0 && ", "}
                                <Link
                                  href={`/players/${player.externalPlayerId}`}
                                  className="hover:text-link hover:underline"
                                >
                                  {player.playerName}
                                </Link>
                              </span>
                            ))}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {!counterTradeId && role !== "COMMISSIONER" && proposingTeam && (
            <div className="policy-chip">Sending from {proposingTeam.name}</div>
          )}

          {counterTradeId ? (
            <div className="text-sm font-medium">
              <span className="block">Receiving team</span>
              <span className="mt-1 block rounded border border-line bg-[var(--surface-chalk)] px-3 py-2.5 font-semibold">
                {receivingTeam?.name || "Loading..."}
              </span>
            </div>
          ) : (
            <label className="block text-sm font-medium text-ink">
              Receiving team
              <select
                value={receivingTeamId}
                onChange={(event) => setReceivingTeamId(event.target.value)}
                required
                className="ui-input mt-1 block"
              >
                <option value="">Choose the other team</option>
                {teams
                  .filter(
                    (team) =>
                      team.id !== proposingTeamId &&
                      (team.user.id !== userId || role === "COMMISSIONER"),
                  )
                  .map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
              </select>
            </label>
          )}

          <div className="grid gap-5 md:grid-cols-2">
            <label className="block text-sm font-medium text-ink">
              {counterTradeId ? "Players you send in the counter" : "Players you send"}
              <select
                multiple
                value={sendIds}
                onChange={(event) => updateSelection(event, setSendIds)}
                className="mt-1.5 h-64 w-full rounded border border-[var(--border-control)] bg-surface p-2 text-sm"
              >
                {sendRoster.map((slot) => (
                  <option
                    key={slot.externalPlayerId}
                    value={slot.externalPlayerId}
                    className="rounded px-2 py-1"
                  >
                    {slot.player?.fullName || slot.externalPlayerId} ({slot.position})
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-xs text-muted">
                Hold Cmd/Ctrl to pick multiple players.
              </span>
            </label>

            <label className="block text-sm font-medium text-ink">
              {counterTradeId ? "Players you receive in the counter" : "Players you receive"}
              <select
                multiple
                value={receiveIds}
                onChange={(event) => updateSelection(event, setReceiveIds)}
                className="mt-1.5 h-64 w-full rounded border border-[var(--border-control)] bg-surface p-2 text-sm"
              >
                {receiveRoster.map((slot) => (
                  <option
                    key={slot.externalPlayerId}
                    value={slot.externalPlayerId}
                    className="rounded px-2 py-1"
                  >
                    {slot.player?.fullName || slot.externalPlayerId} ({slot.position})
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-xs text-muted">
                Hold Cmd/Ctrl to pick multiple players.
              </span>
            </label>
          </div>

          {/* Proposal summary & roster impact */}
          {(selectedSend.length > 0 || selectedReceive.length > 0) && (
            <section
              aria-label="Roster impact summary"
              className="rounded-lg border border-line bg-[var(--surface-chalk)] p-4"
            >
              <p className="ui-eyebrow">Proposal &amp; Roster Impact</p>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div className="trade-side bg-surface" data-direction="send">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase text-muted">
                      {proposingTeam?.name ?? "Sending team"}
                    </span>
                    <span className="score policy-chip">
                      Roster {proposerNetDelta > 0 ? `+${proposerNetDelta}` : proposerNetDelta}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-muted">
                    Sends {selectedSend.length} · Receives {selectedReceive.length}
                  </p>
                  {selectedSend.length > 0 && (
                    <ul className="mt-2 space-y-1 text-sm">
                      {selectedSend.map((slot) => (
                        <li key={slot.externalPlayerId} className="font-medium text-ink">
                          − {slot.player?.fullName || slot.externalPlayerId}{" "}
                          <span className="pos-chip ml-1">{slot.position}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="trade-side bg-surface" data-direction="receive">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase text-muted">
                      {receivingTeam?.name ?? "Receiving team"}
                    </span>
                    <span className="score policy-chip">
                      Roster {receiverNetDelta > 0 ? `+${receiverNetDelta}` : receiverNetDelta}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-muted">
                    Sends {selectedReceive.length} · Receives {selectedSend.length}
                  </p>
                  {selectedReceive.length > 0 && (
                    <ul className="mt-2 space-y-1 text-sm">
                      {selectedReceive.map((slot) => (
                        <li key={slot.externalPlayerId} className="font-medium text-ink">
                          − {slot.player?.fullName || slot.externalPlayerId}{" "}
                          <span className="pos-chip ml-1">{slot.position}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </section>
          )}

          <label className="block text-sm font-medium text-ink">
            Notes (optional)
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={3}
              className="mt-1 block w-full rounded border border-[var(--border-control)] bg-surface px-3 py-2 text-sm"
            />
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving || !proposingTeamId || !receivingTeamId}
              className="ui-button ui-button-primary"
            >
              {saving
                ? "Submitting..."
                : counterTradeId
                  ? "Submit counter offer"
                  : "Submit trade proposal"}
            </button>
            <Link
              href={`/leagues/${params.id}/trades`}
              className="ui-button ui-button-secondary"
            >
              Cancel
            </Link>
          </div>
        </form>
      </main>
    </div>
  );
}
