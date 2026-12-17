"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Navigation from "@/components/Navigation";
import { EmptyState } from "@/components/ui";

type Inbox = {
  enabled: boolean;
  alerts: Array<{ key: string; title: string; detail?: string; href: string; leagueName: string; deadline?: string }>;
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

  useEffect(() => {
    loadInbox().then(setInbox).catch((err: Error) => setError(err.message));
  }, []);

  const update = async (body: { enabled: boolean } | { dismiss: string }) => {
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update inbox");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Navigation />
      <main className="mx-auto max-w-3xl px-4 py-8">
        <Link href="/dashboard" className="mb-2 inline-block text-sm text-orange-600 hover:text-orange-500">&larr; Dashboard</Link>
        <h1 className="text-3xl font-bold">Action inbox</h1>
        <p className="mt-1 text-gray-600 dark:text-gray-400">Trade offers, waiver results, and upcoming draft and lineup deadlines.</p>
        {error && <p role="alert" className="mt-4 text-red-600">{error}</p>}
        {!inbox && !error && <p className="mt-4">Loading inbox…</p>}
        {inbox && (
          <>
            <label className="mt-6 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={inbox.enabled} disabled={busy} onChange={(event) => void update({ enabled: event.target.checked })} />
              Enable in-app alerts (does not change email preferences)
            </label>
            <ul className="mt-5 space-y-3">
              {inbox.alerts.map((alert) => (
                <li key={alert.key} className="ui-card flex flex-wrap items-start justify-between gap-3 p-5">
                  <div className="min-w-0 break-words">
                    <p className="text-xs text-gray-600 dark:text-gray-400">{alert.leagueName}</p>
                    <Link href={alert.href} className="font-semibold text-orange-600 hover:text-orange-500">{alert.title}</Link>
                    {alert.detail && <p className="text-sm">{alert.detail}</p>}
                    {alert.deadline && <p className="text-sm text-gray-600 dark:text-gray-400">
                      <time dateTime={alert.deadline}>{new Date(alert.deadline).toLocaleString()}</time>
                    </p>}
                  </div>
                  <button type="button" disabled={busy} onClick={() => void update({ dismiss: alert.key })}
                    aria-label={`Dismiss: ${alert.title}`} className="ui-button ui-button-secondary disabled:opacity-50">
                    Dismiss
                  </button>
                </li>
              ))}
            </ul>
            {!inbox.alerts.length && <EmptyState className="mt-5">
              {inbox.enabled ? "You’re all caught up." : "In-app alerts are off."}
            </EmptyState>}
          </>
        )}
      </main>
    </>
  );
}
