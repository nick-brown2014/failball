import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchLiveScores } from "@/lib/realtime/watchLiveScores";

describe("live score polling", () => {
  let page: EventTarget & { hidden: boolean };
  let stop: () => void;
  const snapshot = { asOf: "2026-12-14T10:00:00Z", scores: [] };

  beforeEach(() => {
    vi.useFakeTimers();
    page = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal("document", page);
    vi.stubGlobal("EventSource", undefined);
  });

  afterEach(() => {
    stop?.();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("backs off to one minute and returns to the regular interval after recovery", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockImplementation(() => Promise.resolve(Response.json(snapshot)));
    vi.stubGlobal("fetch", fetch);
    const onUpdate = vi.fn();
    stop = watchLiveScores("a", undefined, onUpdate);
    await vi.advanceTimersByTimeAsync(0);
    expect(onUpdate).toHaveBeenLastCalledWith("unavailable");
    await vi.advanceTimersByTimeAsync(29_999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_001);
    expect(fetch).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(fetch).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(onUpdate).toHaveBeenLastCalledWith(snapshot);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it("drops an in-flight response after hiding, resumes on visibility, and stops when forbidden", async () => {
    let finish!: (response: Response) => void;
    const fetch = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    vi.stubGlobal("fetch", fetch);
    const onUpdate = vi.fn();
    stop = watchLiveScores("a", undefined, onUpdate);
    await vi.advanceTimersByTimeAsync(0);
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    finish(Response.json(snapshot));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);

    page.hidden = false;
    page.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith("forbidden");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
