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

  const topPoints = sorted[0]?.projection?.points ?? null;

  return (
    <div
      className="compare-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="watchlist-compare-title"
      onClick={onClose}
    >
      <div
        className="compare-drawer"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="compare-drawer-header">
          <div className="min-w-0">
            <p className="ui-eyebrow">Player Research</p>
            <h2 id="watchlist-compare-title" className="mt-1 text-xl font-bold text-ink">
              Compare Watchlist ({entries.length})
            </h2>
            <p className="mt-1 text-sm text-muted">
              Side-by-side Failball projections, weekly cues, and league availability.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ui-button ui-button-secondary shrink-0"
          >
            Close
          </button>
        </div>

        <div className="compare-drawer-body">
          {sorted.length === 0 ? (
            <div className="ui-empty text-sm">
              No players on your watchlist yet. Click Watch on any player to save them for quick comparison.
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {sorted.map((entry, index) => {
                const isLeader =
                  sorted.length > 1 &&
                  index === 0 &&
                  topPoints != null &&
                  entry.projection?.points === topPoints;
                return (
                  <article
                    key={entry.externalPlayerId}
                    className="compare-card"
                    data-leader={isLeader}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="pos-chip">{entry.player.position}</span>
                            <span className="text-xs font-semibold text-muted">
                              {entry.player.nflTeam || "FA"}
                            </span>
                            {isLeader && (
                              <span className="ui-badge" data-tone="provisional">
                                Top Proj
                              </span>
                            )}
                          </div>
                          <Link
                            href={`/players/${encodeURIComponent(entry.externalPlayerId)}`}
                            className="research-row-name mt-1.5 inline-block"
                          >
                            {entry.player.fullName}
                          </Link>
                        </div>
                        <button
                          type="button"
                          disabled={busyId === entry.externalPlayerId}
                          onClick={() => onRemove(entry.externalPlayerId)}
                          className="ui-button ui-button-ghost min-h-9 px-2 py-1 text-xs text-crimson"
                          aria-label={`Remove ${entry.player.fullName} from watchlist`}
                        >
                          Remove
                        </button>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        <InjuryPill status={entry.player.injuryStatus} />
                        <KickoffByeBadge cue={entry.cue} />
                      </div>

                      <div className="mt-3 border-t border-line pt-3">
                        <ProjectionBadge projection={entry.projection} />
                      </div>

                      {entry.eligibility && (
                        <div className="mt-3">
                          <span className="policy-chip">
                            {waiverAvailabilityLabel(entry.eligibility, timeZone) ||
                              "Free agent"}
                          </span>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
