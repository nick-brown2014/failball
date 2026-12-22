"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { invitePath } from "@/lib/invites";

interface PendingInvite {
  id: string;
  email: string;
  path: string;
  sendCount: number;
  lastSentAt: string | null;
  createdAt: string;
}

interface InviteSummary {
  teamCount: number;
  maxTeams: number;
  pending: PendingInvite[];
}

interface EmailInviteResult {
  email: string;
  status: "sent" | "already_member" | "already_invited" | "not_sent";
  reason?: string;
}

interface RemindResult {
  id: string;
  email: string;
  status: "sent" | "cooldown" | "not_sent";
  reason?: string;
}

function timeAgo(value: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function emailResultLabel(result: EmailInviteResult): string {
  switch (result.status) {
    case "sent":
      return "invite sent";
    case "already_member":
      return "already in the league";
    case "already_invited":
      return "already invited";
    case "not_sent":
      if (result.reason === "notifications_disabled") return "email notifications are off";
      if (result.reason === "email_unavailable") return "email is not configured";
      return "delivery failed";
  }
}

export default function CommissionerInviteBanner({ leagueId }: { leagueId: string }) {
  const pathname = usePathname();
  const [summary, setSummary] = useState<InviteSummary | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const [showEmailForm, setShowEmailForm] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [emailResults, setEmailResults] = useState<EmailInviteResult[] | null>(null);

  const [remindBusy, setRemindBusy] = useState(false);
  const [remindMessage, setRemindMessage] = useState("");

  const [copyBusy, setCopyBusy] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");

  const loadSummary = useCallback(async () => {
    try {
      const response = await fetch(`/api/leagues/${leagueId}/invites/email`, { cache: "no-store" });
      if (!response.ok) {
        setLoadFailed(true);
        return;
      }
      setSummary((await response.json()) as InviteSummary);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [leagueId]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, pathname]);

  const sendReminders = async () => {
    setRemindBusy(true);
    setRemindMessage("");
    try {
      const response = await fetch(`/api/leagues/${leagueId}/invites/email/remind`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await response.json();
      if (!response.ok) {
        setRemindMessage(data.error || "Unable to send reminders");
        return;
      }
      setSummary(data.summary as InviteSummary);
      const results = (data.results ?? []) as RemindResult[];
      const sent = results.filter((result) => result.status === "sent").length;
      const cooldown = results.filter((result) => result.status === "cooldown").length;
      const notSent = results.filter((result) => result.status === "not_sent").length;
      const parts = [`Reminders sent to ${sent}`];
      if (cooldown > 0) parts.push(`${cooldown} reminded in the last 24h`);
      if (notSent > 0) parts.push(`${notSent} not sent`);
      setRemindMessage(results.length === 0 ? "No pending invites to remind" : parts.join(" · "));
    } catch {
      setRemindMessage("Unable to send reminders");
    } finally {
      setRemindBusy(false);
    }
  };

  const sendEmailInvites = async () => {
    setEmailBusy(true);
    setEmailError("");
    setEmailResults(null);
    try {
      const response = await fetch(`/api/leagues/${leagueId}/invites/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emails: emailInput }),
      });
      const data = await response.json();
      if (!response.ok) {
        const details = Array.isArray(data.details)
          ? data.details.map((detail: { message?: string }) => detail.message).filter(Boolean)
          : [];
        setEmailError(details.length > 0 ? details.join("; ") : data.error || "Unable to send invites");
        return;
      }
      setSummary(data.summary as InviteSummary);
      setEmailResults((data.results ?? []) as EmailInviteResult[]);
      setEmailInput("");
    } catch {
      setEmailError("Unable to send invites");
    } finally {
      setEmailBusy(false);
    }
  };

  const copyGenericInvite = async () => {
    setCopyBusy(true);
    setCopyState("idle");
    try {
      const response = await fetch(`/api/leagues/${leagueId}/invites`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await response.json();
      if (!response.ok) {
        setCopyState("error");
        return;
      }
      await navigator.clipboard.writeText(
        new URL(invitePath(data.invite.code), window.location.origin).href
      );
      setCopyState("copied");
      setTimeout(() => setCopyState("idle"), 1500);
    } catch {
      setCopyState("error");
    } finally {
      setCopyBusy(false);
    }
  };

  if (loadFailed || !summary || summary.teamCount >= summary.maxTeams) {
    return null;
  }

  const openSpots = summary.maxTeams - summary.teamCount;
  const pending = summary.pending;

  return (
    <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-8 sm:pt-6">
      <div className="ui-card mb-6 border-l-4 border-l-primary p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="ui-eyebrow mb-1">Roster spots open</p>
            <p className="font-semibold">
              Your league has {summary.teamCount} of {summary.maxTeams} teams
            </p>
            <p className="text-sm text-muted">
              Invite managers to fill the {openSpots} open spot{openSpots === 1 ? "" : "s"}.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowEmailForm((open) => !open)}
              className="ui-button ui-button-primary"
            >
              Invite by email
            </button>
            <button
              type="button"
              onClick={copyGenericInvite}
              disabled={copyBusy}
              className="ui-button ui-button-secondary"
            >
              {copyState === "copied" ? "Link copied" : "Copy invite link"}
            </button>
          </div>
        </div>
        {copyState === "error" && (
          <p className="mt-2 text-sm text-red-600 dark:text-red-400">Could not create an invite link</p>
        )}

        {pending.length > 0 && (
          <div className="mt-4 border-t border-line pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-orange-800 dark:text-orange-200">
                {pending.length} invite{pending.length === 1 ? "" : "s"} waiting to be accepted
              </p>
              <button
                type="button"
                onClick={sendReminders}
                disabled={remindBusy}
                className="ui-button ui-button-secondary"
              >
                {remindBusy ? "Sending…" : "Send reminders"}
              </button>
            </div>
            {remindMessage && <p className="mt-2 text-sm text-muted">{remindMessage}</p>}
            <ul className="mt-2 space-y-1">
              {pending.map((invite) => (
                <li key={invite.id} className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                  <span className="break-all font-medium">{invite.email}</span>
                  <span className="text-muted">
                    {invite.lastSentAt ? `sent ${timeAgo(invite.lastSentAt)}` : "not emailed yet"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {showEmailForm && (
          <div className="mt-4 border-t border-line pt-3">
            <label className="block text-sm font-medium" htmlFor="league-email-invites">
              Invite by email
            </label>
            <textarea
              id="league-email-invites"
              value={emailInput}
              onChange={(event) => setEmailInput(event.target.value)}
              placeholder="friend@example.com, another@example.com"
              rows={2}
              className="ui-input mt-1 text-sm"
            />
            {emailError && (
              <p className="mt-2 text-sm text-red-600 dark:text-red-400">{emailError}</p>
            )}
            {emailResults && emailResults.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm">
                {emailResults.map((result) => (
                  <li key={result.email} className="flex flex-wrap justify-between gap-x-3">
                    <span className="break-all font-medium">{result.email}</span>
                    <span className="text-muted">{emailResultLabel(result)}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-2">
              <button
                type="button"
                onClick={sendEmailInvites}
                disabled={emailBusy || !emailInput.trim()}
                className="ui-button ui-button-primary"
              >
                {emailBusy ? "Sending…" : "Send invites"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
