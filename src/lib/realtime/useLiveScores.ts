"use client";

import { useEffect, useState } from "react";
import { SNAPSHOT_STALE_MS, type ScoreSnapshot } from "./liveScoreState";
import { watchLiveScores } from "./watchLiveScores";

export function useLiveScores(leagueId?: string, matchupId?: string) {
  const key = JSON.stringify([leagueId, matchupId]);
  const [state, setState] = useState<{
    key: string;
    snapshot: ScoreSnapshot | null;
    receivedAt: number;
    unavailable: boolean;
    forbidden: boolean;
  }>();
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!leagueId) return;
    const stop = watchLiveScores(leagueId, matchupId, (update) => {
      const receivedAt = Date.now();
      setNow(receivedAt);
      setState((previous) => ({
        key,
        snapshot: update === "forbidden" ? null : update === "unavailable"
          ? previous?.key === key ? previous.snapshot : null
          : update,
        receivedAt: update === "unavailable" && previous?.key === key
          ? previous.receivedAt : receivedAt,
        unavailable: update === "unavailable",
        forbidden: update === "forbidden",
      }));
    });
    function tick() {
      if (!document.hidden) setNow(Date.now());
    }
    const clock = setInterval(tick, 5_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      stop();
      clearInterval(clock);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [key, leagueId, matchupId]);

  const current = state?.key === key ? state : undefined;
  const snapshot = current?.snapshot;
  const elapsedMs = current ? Math.max(0, now - current.receivedAt) : 0;
  return {
    scores: snapshot?.scores ?? [],
    snapshotStale: !snapshot || current.unavailable || elapsedMs >= SNAPSHOT_STALE_MS,
    forbidden: current?.forbidden ?? false,
    scoreAgeMs: (updatedAt: string) =>
      snapshot ? Date.parse(snapshot.asOf) - Date.parse(updatedAt) + elapsedMs : 0,
  };
}
