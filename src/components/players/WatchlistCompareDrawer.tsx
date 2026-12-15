"use client";

import Link from "next/link";
import type { WatchlistItem } from "@/lib/watchlist/useWatchlist";
import { waiverAvailabilityLabel } from "@/lib/waivers/display";
import { InjuryPill, KickoffByeBadge, ProjectionBadge } from "./WeeklyCues";

export default function WatchlistCompareDrawer({
  open = true,
  onClose,
  entries,
  timeZone = "UTC",
  busyId = null,
  onRemove,
}: {
  open?: boolean;
  onClose: () => void;
  entries: WatchlistItem[];
  timeZone?: string;
  busyId?: string | null;
  onRemove: (externalPlayerId: string) => void;
}) {
  if (!open) return null;

  const sorted = [...entries].sort((a, b) => {
    const ap = a.projection?.points ?? -9999;
    const bp = b.projection?.points ?? -9999;
    return bp - ap || a.player.fullName.localeCompare(b.player.fullName);
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="watchlist-compare-title"
    >
      <div className="max-h-[85vh] w-full max-w-4xl overflow-y-auto rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800">
        <div className="flex items-start justify-between gap-4 border-b border-gray-200 pb-4 dark:border-gray-700">
          <div>
            <h2 id="watchlist-compare-title" className="text-xl font-bold">
              Compare Watchlist ({entries.length})
            </h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Side-by-side Failball projections, weekly cues, and league availability.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-700"
          >
            Close
          </button>
        </div>

        {sorted.length === 0 ? (
          <p className="py-8 text-center text-sm text-gray-500">
            No players on your watchlist yet. Click Watch on any player to save them for quick comparison.
          </p>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {sorted.map((entry) => (
              <div
                key={entry.externalPlayerId}
                className="flex flex-col justify-between rounded-lg border border-gray-200 p-4 dark:border-gray-700"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link
                        href={`/players/${encodeURIComponent(entry.externalPlayerId)}`}
                        className="font-semibold text-orange-600 hover:underline"
                      >
                        {entry.player.fullName}
                      </Link>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {entry.player.position} · {entry.player.nflTeam || "FA"}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === entry.externalPlayerId}
                      onClick={() => onRemove(entry.externalPlayerId)}
                      className="text-xs text-gray-500 hover:text-red-600 disabled:opacity-40"
                      aria-label={`Remove ${entry.player.fullName} from watchlist`}
                    >
                      Remove
                    </button>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <InjuryPill status={entry.player.injuryStatus} />
                    <KickoffByeBadge cue={entry.cue} />
                  </div>

                  <div className="mt-3 border-t border-gray-100 pt-3 dark:border-gray-700">
                    <ProjectionBadge projection={entry.projection} />
                  </div>

                  {entry.eligibility && (
                    <p className="mt-2 text-xs text-gray-600 dark:text-gray-300">
                      Status: {waiverAvailabilityLabel(entry.eligibility, timeZone)}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
