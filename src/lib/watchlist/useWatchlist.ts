"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  WeeklyPlayerCue,
  WeeklyProjectionSummary,
} from "@/lib/projections/weekly";
import type { WaiverAvailability } from "@/lib/waivers/display";

export interface WatchlistItem {
  id: string;
  externalPlayerId: string;
  note: string | null;
  createdAt: string;
  player: {
    externalPlayerId: string;
    fullName: string;
    position: string;
    nflTeam: string | null;
    injuryStatus: string | null;
  };
  cue: WeeklyPlayerCue | null;
  projection: WeeklyProjectionSummary | null;
  eligibility: WaiverAvailability | null;
}

export function useWatchlist(leagueId: string | undefined) {
  const [entries, setEntries] = useState<WatchlistItem[]>([]);
  const [watchedIds, setWatchedIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [timeZone, setTimeZone] = useState("UTC");

  const refresh = useCallback(async () => {
    if (!leagueId) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/leagues/${leagueId}/watchlist`, {
        cache: "no-store",
      });
      if (!response.ok) return;
      const payload = (await response.json()) as {
        entries: WatchlistItem[];
        timeZone?: string;
      };
      setEntries(payload.entries);
      setWatchedIds(new Set(payload.entries.map((entry) => entry.externalPlayerId)));
      if (payload.timeZone) setTimeZone(payload.timeZone);
      setError("");
    } catch {
      setError("Unable to load watchlist");
    } finally {
      setLoading(false);
    }
  }, [leagueId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggleWatchlist = useCallback(
    async (externalPlayerId: string) => {
      if (!leagueId) return;
      const currentlyWatched = watchedIds.has(externalPlayerId);
      setBusyId(externalPlayerId);
      setError("");
      setWatchedIds((prev) => {
        const next = new Set(prev);
        if (currentlyWatched) next.delete(externalPlayerId);
        else next.add(externalPlayerId);
        return next;
      });
      try {
        const response = currentlyWatched
          ? await fetch(
              `/api/leagues/${leagueId}/watchlist?externalPlayerId=${encodeURIComponent(externalPlayerId)}`,
              { method: "DELETE" },
            )
          : await fetch(`/api/leagues/${leagueId}/watchlist`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ externalPlayerId }),
            });
        if (!response.ok) {
          throw new Error("Watchlist update failed");
        }
        await refresh();
      } catch {
        setWatchedIds((prev) => {
          const next = new Set(prev);
          if (currentlyWatched) next.add(externalPlayerId);
          else next.delete(externalPlayerId);
          return next;
        });
        setError("Unable to update watchlist");
      } finally {
        setBusyId(null);
      }
    },
    [leagueId, refresh, watchedIds],
  );

  const isWatched = useCallback(
    (externalPlayerId: string) => watchedIds.has(externalPlayerId),
    [watchedIds],
  );

  return useMemo(
    () => ({
      entries,
      watchedIds,
      loading,
      busyId,
      error,
      timeZone,
      refresh,
      toggleWatchlist,
      isWatched,
    }),
    [entries, watchedIds, loading, busyId, error, timeZone, refresh, toggleWatchlist, isWatched],
  );
}
