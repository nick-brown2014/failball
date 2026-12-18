"use client";

import Link from "next/link";
import WatchlistButton from "@/components/players/WatchlistButton";
import {
  InjuryPill,
  KickoffByeBadge,
  ProjectionBadge,
} from "@/components/players/WeeklyCues";
import type {
  WeeklyPlayerCue,
  WeeklyProjectionSummary,
} from "@/lib/projections/weekly";

export interface PlayerDetail {
  externalPlayerId?: string;
  fullName: string;
  position: string | null;
  nflTeam: string | null;
  injuryStatus: string | null;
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
}

export default function PlayerDetailPanel({
  player,
  watched,
  watchlistBusy,
  onToggleWatchlist,
}: {
  player: PlayerDetail | null;
  watched?: boolean;
  watchlistBusy?: boolean;
  onToggleWatchlist?: (externalPlayerId: string) => void;
}) {
  if (!player) {
    return (
      <aside className="ui-card research-section">
        <p className="ui-eyebrow">Scouting Card</p>
        <h2 className="mt-1 text-lg font-bold">Player details</h2>
        <div className="ui-empty mt-4 text-sm">
          Select a player to see their Failball projection, weekly cues, and history.
        </div>
      </aside>
    );
  }

  return (
    <aside className="ui-card research-section border-t-4 border-t-primary">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="pos-chip">{player.position ?? "TBD"}</span>
            <span className="text-xs font-semibold text-muted">
              {player.nflTeam || "Free agent"}
            </span>
          </div>
          <h2 className="mt-1.5 text-xl font-bold">
            {player.externalPlayerId ? (
              <Link
                href={`/players/${encodeURIComponent(player.externalPlayerId)}`}
                className="research-row-name text-xl"
              >
                {player.fullName}
              </Link>
            ) : (
              player.fullName
            )}
          </h2>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {player.externalPlayerId && onToggleWatchlist && (
            <WatchlistButton
              watched={Boolean(watched)}
              busy={Boolean(watchlistBusy)}
              playerName={player.fullName}
              onToggle={() => onToggleWatchlist(player.externalPlayerId!)}
            />
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <InjuryPill status={player.injuryStatus} />
        {player.cue && <KickoffByeBadge cue={player.cue} />}
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div className="research-stat-tile">
          <dt className="ui-eyebrow">Last season</dt>
          <dd className="score mt-1 text-base font-bold text-ink">
            {player.lastSeason
              ? `${player.lastSeason.totalPoints.toFixed(1)} pts`
              : "—"}
          </dd>
          {player.lastSeason && (
            <dd className="score text-xs text-muted">
              {player.lastSeason.avgPoints.toFixed(1)}/g · {player.lastSeason.weeksPlayed}g
            </dd>
          )}
        </div>
        <div className="research-stat-tile">
          <dt className="ui-eyebrow">Season Failball proj</dt>
          <dd className="score mt-1 text-base font-bold text-link">
            {player.projected?.totalPoints != null
              ? `${player.projected.totalPoints.toFixed(1)} pts`
              : player.projection?.seasonTotalPoints != null
                ? `${player.projection.seasonTotalPoints.toFixed(1)} pts`
                : "—"}
          </dd>
          {player.projected?.avgPoints != null && (
            <dd className="score text-xs text-muted">
              {player.projected.avgPoints.toFixed(1)}/g
            </dd>
          )}
        </div>
      </dl>

      <div className="research-stat-tile mt-3">
        <h3 className="ui-eyebrow">Translated Failball projection</h3>
        <div className="mt-2">
          <ProjectionBadge projection={player.projection} />
        </div>
      </div>
    </aside>
  );
}
