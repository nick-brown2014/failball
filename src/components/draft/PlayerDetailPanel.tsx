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
      <aside className="rounded-lg bg-white p-5 shadow-lg dark:bg-gray-800">
        <h2 className="text-lg font-semibold">Player details</h2>
        <p className="mt-4 text-sm text-gray-500">
          Select a player to see their Failball projection, weekly cues, and history.
        </p>
      </aside>
    );
  }

  return (
    <aside className="rounded-lg bg-white p-5 shadow-lg dark:bg-gray-800">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-bold">
            {player.externalPlayerId ? (
              <Link
                href={`/players/${encodeURIComponent(player.externalPlayerId)}`}
                className="hover:text-orange-600"
              >
                {player.fullName}
              </Link>
            ) : (
              player.fullName
            )}
          </h2>
          <p className="mt-1 text-sm text-gray-500">
            {player.position ?? "Position TBD"} · {player.nflTeam || "Free agent"}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <InjuryPill status={player.injuryStatus} />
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

      {player.cue && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <KickoffByeBadge cue={player.cue} />
        </div>
      )}

      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div className="rounded border border-gray-200 p-3 dark:border-gray-700">
          <dt className="text-gray-500">Last season</dt>
          <dd className="mt-1 font-semibold">
            {player.lastSeason
              ? `${player.lastSeason.totalPoints.toFixed(1)} pts (${player.lastSeason.avgPoints.toFixed(1)}/g)`
              : "—"}
          </dd>
        </div>
        <div className="rounded border border-gray-200 p-3 dark:border-gray-700">
          <dt className="text-gray-500">Season Failball proj</dt>
          <dd className="mt-1 font-semibold text-orange-600">
            {player.projected?.totalPoints != null
              ? `${player.projected.totalPoints.toFixed(1)} pts`
              : player.projection?.seasonTotalPoints != null
                ? `${player.projection.seasonTotalPoints.toFixed(1)} pts`
                : "—"}
          </dd>
        </div>
      </dl>

      <div className="mt-4 rounded border border-gray-200 p-3 dark:border-gray-700">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
          Translated Failball projection
        </h3>
        <div className="mt-2">
          <ProjectionBadge projection={player.projection} />
        </div>
      </div>
    </aside>
  );
}
