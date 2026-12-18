"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { BadgeTone } from "@/components/ui";

interface Player {
  fullName: string;
  externalPlayerId: string;
  position: string;
}

interface TradePlayer {
  teamId: string;
  externalPlayerId: string;
  playerName: string;
  player: Player | null;
}

interface Trade {
  id: string;
  proposingTeamId: string;
  receivingTeamId: string;
  status: string;
  expiresAt: string;
  proposedAt: string;
  respondedAt: string | null;
  vetoCount: number;
  vetoThreshold: number;
  notes: string | null;
  proposingTeam: { id: string; name: string; user: { name: string | null; email: string } };
  receivingTeam: { id: string; name: string; user: { name: string | null; email: string } };
  players: TradePlayer[];
}

interface TradeResponse {
  viewer: { teamId: string | null; role: string };
  trades: Trade[];
}

function teamPlayers(trade: Trade, teamId: string) {
  return trade.players.filter((player) => player.teamId === teamId);
}

function ownerName(owner: { name: string | null; email: string }) {
  return owner.name || owner.email;
}

function tradeStatusTone(status: string): BadgeTone {
  switch (status) {
    case "PENDING":
      return "provisional";
    case "COMPLETED":
      return "final";
    case "VETOED":
    case "REJECTED":
      return "stale";
    default:
      return "scheduled";
  }
}

function tradeStatusLabel(status: string): string {
  if (status === "EXPIRED") return "Expired";
  if (status === "WITHDRAWN") return "Withdrawn";
  return status;
}

export default function TradesPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<TradeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const loadTrades = useCallback(async () => {
    const response = await fetch(`/api/leagues/${params.id}/trades`, {
      cache: "no-store",
    });
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(
        `${payload.error || "Unable to load trades"} (${payload.code || "INTERNAL_ERROR"})`,
      );
    }
    setData(payload);
  }, [params.id]);

  useEffect(() => {
    void loadTrades()
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, [loadTrades]);

  const performAction = async (
    trade: Trade,
    action: string,
    extra: Record<string, unknown> = {},
  ) => {
    setBusy(`${trade.id}:${action}`);
    setActionError("");
    try {
      const response = await fetch(
        `/api/leagues/${params.id}/trades/${trade.id}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, ...extra }),
        },
      );
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(
          `${payload.error || "Trade action failed"} (${payload.code || "INTERNAL_ERROR"})`,
        );
      }
      await loadTrades();
    } catch (err) {
      await loadTrades().catch(() => {});
      setActionError(err instanceof Error ? err.message : "Trade action failed");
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
  if (error || !data) {
    return (
      <div className="min-h-screen">
        <main className="mx-auto max-w-5xl px-4 py-8">
          <div role="alert" className="research-callout-danger">
            {error || "Unable to load trades"}
          </div>
        </main>
      </div>
    );
  }

  const incoming = data.trades.filter(
    (trade) => trade.receivingTeamId === data.viewer.teamId,
  );
  const outgoing = data.trades.filter(
    (trade) => trade.proposingTeamId === data.viewer.teamId,
  );
  const ownTradeIds = new Set([...incoming, ...outgoing].map((trade) => trade.id));
  const leagueTrades = data.trades.filter((trade) => !ownTradeIds.has(trade.id));
  const sections = [
    { title: "Incoming", eyebrow: "Awaiting Your Decision", trades: incoming },
    { title: "Outgoing", eyebrow: "Your Proposals", trades: outgoing },
    { title: "League", eyebrow: "Around the Clubhouse", trades: leagueTrades },
  ];

  return (
    <div className="research-page min-h-screen font-sans">
      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        <header className="gameday-heading">
          <div>
            <Link
              href={`/leagues/${params.id}/overview`}
              className="text-sm font-semibold text-link hover:underline"
            >
              &larr; Back to league
            </Link>
            <p className="ui-eyebrow mt-3">Trade Desk</p>
            <h1 className="mt-1 text-3xl font-bold text-ink">Trades</h1>
            <p className="mt-1 text-sm text-muted">Propose and review roster trades.</p>
          </div>
          <Link
            href={`/leagues/${params.id}/trades/new`}
            className="ui-button ui-button-primary"
          >
            Propose trade
          </Link>
        </header>

        {actionError && (
          <div role="alert" className="research-callout-danger mb-5">
            {actionError}
          </div>
        )}

        {sections.map((section) => (
          <section key={section.title} className="mb-8">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <div>
                <p className="ui-eyebrow">{section.eyebrow}</p>
                <h2 className="mt-0.5 text-xl font-bold">{section.title}</h2>
              </div>
              <span className="score policy-chip">{section.trades.length}</span>
            </div>

            {section.trades.length === 0 ? (
              <div className="ui-empty py-6 text-sm">No trades here.</div>
            ) : (
              <div className="space-y-4">
                {section.trades.map((trade) => {
                  const canReceive = trade.receivingTeamId === data.viewer.teamId;
                  const canVeto =
                    !!data.viewer.teamId &&
                    trade.proposingTeamId !== data.viewer.teamId &&
                    trade.receivingTeamId !== data.viewer.teamId &&
                    (trade.status === "PENDING" || trade.status === "COMPLETED");
                  const pending = trade.status === "PENDING";
                  const proposingPlayers = teamPlayers(trade, trade.proposingTeamId);
                  const receivingPlayers = teamPlayers(trade, trade.receivingTeamId);
                  const delta = receivingPlayers.length - proposingPlayers.length;
                  return (
                    <article
                      id={trade.id}
                      key={trade.id}
                      data-pending={pending}
                      className="ui-card trade-card scroll-mt-40"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-base font-bold text-ink">
                            {trade.proposingTeam.name}{" "}
                            <span className="font-normal text-muted">for</span>{" "}
                            {trade.receivingTeam.name}
                          </p>
                          <p className="mt-0.5 text-xs text-muted">
                            {ownerName(trade.proposingTeam.user)} &rarr;{" "}
                            {ownerName(trade.receivingTeam.user)}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="score policy-chip">
                            {proposingPlayers.length} for {receivingPlayers.length}
                            {delta !== 0 ? ` (${delta > 0 ? `+${delta}` : delta} net)` : ""}
                          </span>
                          <span
                            className="ui-badge"
                            data-tone={tradeStatusTone(trade.status)}
                          >
                            {tradeStatusLabel(trade.status)}
                          </span>
                        </div>
                      </div>

                      <div className="mt-4 grid gap-3 md:grid-cols-2">
                        <div className="trade-side" data-direction="send">
                          <p className="ui-eyebrow">From {trade.proposingTeam.name}</p>
                          {proposingPlayers.length === 0 ? (
                            <p className="mt-1.5 text-sm text-muted">No players</p>
                          ) : (
                            <ul className="mt-2 space-y-1.5">
                              {proposingPlayers.map((player) => (
                                <li
                                  key={player.externalPlayerId}
                                  className="flex items-center justify-between gap-2 text-sm"
                                >
                                  <Link
                                    href={`/players/${player.externalPlayerId}`}
                                    className="font-semibold text-ink hover:text-link hover:underline"
                                  >
                                    {player.playerName}
                                  </Link>
                                  {player.player?.position && (
                                    <span className="pos-chip">{player.player.position}</span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="trade-side" data-direction="receive">
                          <p className="ui-eyebrow">From {trade.receivingTeam.name}</p>
                          {receivingPlayers.length === 0 ? (
                            <p className="mt-1.5 text-sm text-muted">No players</p>
                          ) : (
                            <ul className="mt-2 space-y-1.5">
                              {receivingPlayers.map((player) => (
                                <li
                                  key={player.externalPlayerId}
                                  className="flex items-center justify-between gap-2 text-sm"
                                >
                                  <Link
                                    href={`/players/${player.externalPlayerId}`}
                                    className="font-semibold text-ink hover:text-link hover:underline"
                                  >
                                    {player.playerName}
                                  </Link>
                                  {player.player?.position && (
                                    <span className="pos-chip">{player.player.position}</span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>

                      <div className="score mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
                        {pending && (
                          <span>Expires {new Date(trade.expiresAt).toLocaleString()}</span>
                        )}
                        {trade.status === "EXPIRED" && (
                          <span>
                            Expired{" "}
                            {new Date(trade.respondedAt ?? trade.expiresAt).toLocaleString()}
                          </span>
                        )}
                        {trade.status === "WITHDRAWN" && trade.respondedAt && (
                          <span>
                            Withdrawn {new Date(trade.respondedAt).toLocaleString()}
                          </span>
                        )}
                        <span>
                          Vetoes {trade.vetoCount}/{trade.vetoThreshold}
                        </span>
                      </div>

                      {trade.notes && (
                        <p className="mt-2.5 rounded border border-line bg-[var(--surface-chalk)] px-3 py-2 text-sm text-ink">
                          {trade.notes}
                        </p>
                      )}

                      <div className="mt-4 flex flex-wrap gap-2">
                        {pending && trade.proposingTeamId === data.viewer.teamId && (
                          <button
                            type="button"
                            onClick={() => void performAction(trade, "withdraw")}
                            disabled={busy !== null}
                            className="ui-button ui-button-secondary min-h-10 px-3.5 py-1.5 text-sm"
                          >
                            Withdraw
                          </button>
                        )}
                        {canReceive && pending && (
                          <>
                            <button
                              type="button"
                              onClick={() => void performAction(trade, "accept")}
                              disabled={busy !== null}
                              className="ui-button ui-button-primary min-h-10 px-4 py-1.5 text-sm"
                            >
                              {busy === `${trade.id}:accept` ? "Accepting..." : "Accept"}
                            </button>
                            <button
                              type="button"
                              onClick={() => void performAction(trade, "reject")}
                              disabled={busy !== null}
                              className="ui-button ui-button-secondary min-h-10 px-3.5 py-1.5 text-sm"
                            >
                              Reject
                            </button>
                            <Link
                              href={`/leagues/${params.id}/trades/new?counterTradeId=${trade.id}`}
                              className="ui-button ui-button-secondary min-h-10 px-3.5 py-1.5 text-sm"
                            >
                              Counter
                            </Link>
                          </>
                        )}
                        {canVeto && (
                          <button
                            type="button"
                            onClick={() => void performAction(trade, "veto")}
                            disabled={busy !== null}
                            className="ui-button ui-button-danger min-h-10 px-3.5 py-1.5 text-sm"
                          >
                            Veto
                          </button>
                        )}
                        {data.viewer.role === "COMMISSIONER" && pending && (
                          <>
                            <button
                              type="button"
                              onClick={() => void performAction(trade, "force_approve")}
                              disabled={busy !== null}
                              className="ui-button ui-button-secondary min-h-10 px-3.5 py-1.5 text-sm"
                            >
                              Force approve
                            </button>
                            <button
                              type="button"
                              onClick={() => void performAction(trade, "force_veto")}
                              disabled={busy !== null}
                              className="ui-button ui-button-danger min-h-10 px-3.5 py-1.5 text-sm"
                            >
                              Force veto
                            </button>
                          </>
                        )}
                        {data.viewer.role === "COMMISSIONER" &&
                          trade.status === "COMPLETED" && (
                            <button
                              type="button"
                              onClick={() => void performAction(trade, "force_veto")}
                              disabled={busy !== null}
                              className="ui-button ui-button-danger min-h-10 px-3.5 py-1.5 text-sm"
                            >
                              Force veto
                            </button>
                          )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ))}
      </main>
    </div>
  );
}
