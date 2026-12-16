"use client";

export default function WatchlistButton({
  watched,
  busy = false,
  playerName,
  onToggle,
  compact = false,
}: {
  watched: boolean;
  busy?: boolean;
  playerName: string;
  onToggle: () => void;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      aria-pressed={watched}
      aria-label={watched ? `Remove ${playerName} from watchlist` : `Save ${playerName} to watchlist`}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      className={`inline-flex items-center gap-1 rounded border text-xs font-medium transition-colors disabled:opacity-50 ${
        compact ? "px-2 py-1" : "px-2.5 py-1"
      } ${
        watched
          ? "border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-600 dark:bg-amber-900/30 dark:text-amber-300"
          : "border-gray-300 bg-white text-gray-700 hover:border-amber-400 hover:text-amber-700 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
      }`}
    >
      <span aria-hidden="true">{watched ? "★" : "☆"}</span>
      {!compact && <span>{watched ? "Saved" : "Watch"}</span>}
    </button>
  );
}
