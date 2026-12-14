import type { ScoreSnapshot } from "./liveScoreState";

const POLL_MS = 15_000;
const MAX_RETRY_MS = 60_000;
const REQUEST_TIMEOUT_MS = 8_000;
const MIN_REFRESH_MS = 1_000;

export function watchLiveScores(
  leagueId: string,
  matchupId: string | undefined,
  onUpdate: (update: ScoreSnapshot | "unavailable" | "forbidden") => void,
) {
  const query = new URLSearchParams({ leagueId });
  const streamUrl = `/api/live/stream?${query}`;
  if (matchupId) query.set("matchupId", matchupId);
  const snapshotUrl = `/api/live/snapshot?${query}`;

  let source: EventSource | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | undefined;
  let backoff = POLL_MS;
  let refreshPending = false;
  let lastStartedAt = -Infinity;
  let stopped = false;

  function schedule(ms: number) {
    clearTimeout(timer);
    if (!stopped && !document.hidden) timer = setTimeout(readSnapshot, ms);
  }

  function refresh() {
    if (request) {
      refreshPending = true;
    } else {
      schedule(Math.max(0, MIN_REFRESH_MS - (Date.now() - lastStartedAt)));
    }
  }

  async function readSnapshot() {
    if (stopped || document.hidden || request) return;
    const controller = new AbortController();
    lastStartedAt = Date.now();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let nextDelay = POLL_MS;
    try {
      const response = await fetch(snapshotUrl, { cache: "no-store", signal: controller.signal });
      if (request !== controller) return;
      if (response.status === 401 || response.status === 403) {
        onUpdate("forbidden");
        stop();
        return;
      }
      if (!response.ok) throw new Error("Unable to refresh scores");
      const snapshot = await response.json() as ScoreSnapshot;
      if (request !== controller) return;
      onUpdate(snapshot);
      backoff = POLL_MS;
      if (refreshPending) nextDelay = Math.max(0, MIN_REFRESH_MS - (Date.now() - lastStartedAt));
    } catch {
      if (request !== controller) return;
      onUpdate("unavailable");
      backoff = Math.min(backoff * 2, MAX_RETRY_MS);
      nextDelay = backoff;
    } finally {
      clearTimeout(timeout);
      if (request === controller) {
        request = undefined;
        refreshPending = false;
        schedule(nextDelay);
      }
    }
  }

  function pause() {
    source?.close();
    source = undefined;
    clearTimeout(timer);
    request?.abort();
    request = undefined;
    refreshPending = false;
  }

  function wake() {
    if (stopped || document.hidden || source) return;
    if (typeof EventSource !== "undefined") {
      source = new EventSource(streamUrl);
      source.onopen = refresh;
      source.addEventListener("matchup-scores", () => {
        if (backoff === POLL_MS) refresh();
      });
    }
    refresh();
  }

  function onVisibilityChange() {
    if (document.hidden) pause();
    else wake();
  }

  function stop() {
    stopped = true;
    document.removeEventListener("visibilitychange", onVisibilityChange);
    pause();
  }

  document.addEventListener("visibilitychange", onVisibilityChange);
  wake();
  return stop;
}
