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
      data-watched={watched}
      aria-label={watched ? `Remove ${playerName} from watchlist` : `Save ${playerName} to watchlist`}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      className={`watch-btn ${compact ? "px-2" : "px-2.5"}`}
    >
      <span aria-hidden="true">{watched ? "★" : "☆"}</span>
      {!compact && <span>{watched ? "Saved" : "Watch"}</span>}
    </button>
  );
}
