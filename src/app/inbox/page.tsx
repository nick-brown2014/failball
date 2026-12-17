"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Navigation from "@/components/Navigation";
import { EmptyState } from "@/components/ui";

type Inbox = {
  enabled: boolean;
  alerts: Array<{ key: string; title: string; detail?: string; href: string; leagueName: string; deadline?: string; read: boolean }>;
};

async function loadInbox(): Promise<Inbox> {
  const response = await fetch("/api/inbox", { cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Unable to load inbox");
  return data;
}

export default function InboxPage() {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    loadInbox().then(setInbox).catch((err: Error) => setError(err.message));
  }, []);

  const update = async (body: { enabled: boolean } | { dismiss: string } | { read: string }) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/inbox", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error("Unable to update inbox");
      setInbox(await loadInbox());
      setNotice("dismiss" in body ? "Alert dismissed." : "read" in body ? "Marked as read." : "Alert preferences updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update inbox");
    } finally {
      setBusy(false);
    }
  };

  const unreadCount = inbox?.alerts.filter((alert) => !alert.read).length ?? 0;
  const visibleAlerts = inbox?.alerts.filter((alert) => !unreadOnly || !alert.read) ?? [];

  return (
    <>
      <Navigation />
      <main className="gameday-page mx-auto max-w-4xl px-4 py-8">
        <Link href="/dashboard" className="mb-2 inline-block text-sm text-orange-600 hover:text-orange-500">&larr; Dashboard</Link>
        <div className="gameday-heading">
          <div>
            <p className="ui-eyebrow mb-2">Your next move</p>
            <h1 className="text-3xl font-bold sm:text-4xl">Action inbox</h1>
            <p className="mt-2 max-w-lg text-sm text-muted">Trade offers, waiver results, and upcoming draft and lineup deadlines.</p>
          </div>
          {inbox && <p className="text-sm text-muted"><span className="score text-3xl font-bold text-ink">{unreadCount}</span> unread</p>}
        </div>
        <p role="status" className="sr-only">{notice}</p>
        {error && <p role="alert" className="mt-4 text-red-600">{error}</p>}
        {!inbox && !error && <p className="mt-4">Loading inbox…</p>}
        {inbox && (
          <>
            <label className="flex min-h-11 items-center gap-3 text-xs text-muted">
              <input type="checkbox" checked={inbox.enabled} disabled={busy} onChange={(event) => void update({ enabled: event.target.checked })} />
              Enable in-app alerts (does not change email preferences)
            </label>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
              <h2 className="ui-eyebrow">Personal alerts</h2>
              <div className="flex gap-1" aria-label="Filter alerts" role="group">
                <button type="button" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)} className={`ui-button ${!unreadOnly ? "ui-button-primary" : "ui-button-ghost"}`}>All alerts</button>
                <button type="button" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)} className={`ui-button ${unreadOnly ? "ui-button-primary" : "ui-button-ghost"}`}>Unread ({unreadCount})</button>
              </div>
            </div>
            <ul className="mt-4 space-y-3">
              {visibleAlerts.map((alert) => (
                <li key={alert.key} className="inbox-alert ui-card" data-read={alert.read}>
                  <div className="min-w-0 break-words">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <span className="inbox-priority" data-priority={alert.key.startsWith("waiver:") ? "result" : "action"}>{alert.key.startsWith("waiver:") ? "Waiver result" : alert.key.startsWith("trade:") ? "Decision needed" : "Upcoming deadline"}</span>
                      <span className="text-xs text-muted">· {alert.read ? "Read" : "Unread"}</span>
                    </div>
                    <p className="text-xs text-muted">{alert.leagueName}</p>
                    <Link href={alert.href} className="inbox-alert-title" onClick={() => { if (!alert.read) void update({ read: alert.key }); }}>{alert.title}</Link>
                    {alert.detail && <p className="text-sm text-muted">{alert.detail}</p>}
                    {alert.deadline && <p className="mt-2 text-xs font-semibold text-link">
                      Due <time dateTime={alert.deadline}>{new Date(alert.deadline).toLocaleString()}</time>
                    </p>}
                  </div>
                  <div className="inbox-actions">
                  {!alert.read && <button type="button" disabled={busy} onClick={() => void update({ read: alert.key })} aria-label={`Mark as read: ${alert.title}`} className="ui-button ui-button-ghost text-xs">Mark as read</button>}
                  <button type="button" disabled={busy} onClick={() => void update({ dismiss: alert.key })}
                    aria-label={`Dismiss: ${alert.title}`} className="ui-button ui-button-secondary text-xs disabled:opacity-50">
                    Dismiss
                  </button>
                  </div>
                </li>
              ))}
            </ul>
            {!visibleAlerts.length && <EmptyState className="mt-5">
              {inbox.enabled ? unreadOnly && inbox.alerts.length ? "No unread alerts. Your read alerts are under All alerts." : "You’re all caught up." : "In-app alerts are off."}
            </EmptyState>}
          </>
        )}
      </main>
    </>
  );
}
