import { formatSseFrame, subscribe } from "@/lib/realtime/events";
import { authorizeLiveScores, isLeagueMember } from "@/lib/realtime/liveScoreAccess";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const HEARTBEAT_MS = 25_000;

export async function GET(request: Request) {
  const access = await authorizeLiveScores(request);
  if (access instanceof Response) return access;

  const { leagueId, userId } = access;
  const encoder = new TextEncoder();

  let unsubscribe: (() => void) | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  function cleanup() {
    closed = true;
    unsubscribe?.();
    if (heartbeat) clearInterval(heartbeat);
    request.signal.removeEventListener("abort", abort);
  }
  let abort: () => void;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        if (!closed) controller.enqueue(encoder.encode(chunk));
      };
      abort = () => {
        if (closed) return;
        cleanup();
        controller.close();
      };
      if (request.signal.aborted) return abort();
      request.signal.addEventListener("abort", abort, { once: true });

      send(": connected\n\n");

      unsubscribe = subscribe((event) => {
        const matchups = event.matchups.filter((matchup) => matchup.leagueId === leagueId);
        if (matchups.length === 0) return;
        void isLeagueMember(userId, leagueId)
          .then((member) => {
            if (!member) return abort();
            send(formatSseFrame({ ...event, matchups }));
          })
          .catch(abort);
      });

      heartbeat = setInterval(() => send(": ping\n\n"), HEARTBEAT_MS);
    },
    cancel: cleanup,
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "private, no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
