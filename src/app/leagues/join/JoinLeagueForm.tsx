"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import Navigation from "@/components/Navigation";

interface ValidationError {
  field: string;
  message: string;
}

export default function JoinLeagueForm({ initialCode, leagueName, initialError, alreadyJoinedId }: {
  initialCode: string;
  leagueName?: string;
  initialError?: string;
  alreadyJoinedId?: string;
}) {
  const router = useRouter();
  const [code, setCode] = useState(initialCode);
  const [teamName, setTeamName] = useState("");
  const [errors, setErrors] = useState<ValidationError[]>([]);
  const [error, setError] = useState(initialError || "");
  const [joinedId, setJoinedId] = useState(alreadyJoinedId);
  const [blockedCode, setBlockedCode] = useState(initialError ? initialCode : "");
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setErrors([]);

    try {
      const response = await fetch("/api/leagues/join", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ code, teamName }),
      });
      const data = await response.json();

      if (!response.ok) {
        setError(data.error || "Unable to join league");
        setErrors(data.details || []);
        if (data.leagueId) setJoinedId(data.leagueId);
        return;
      }

      router.push(`/leagues/${data.league.id}/overview`);
    } catch {
      setError("An error occurred while joining the league");
    } finally {
      setSubmitting(false);
    }
  };

  const fieldError = (field: string) =>
    errors.find((item) => item.field === field)?.message;

  return (
    <div className="font-sans min-h-screen w-full">
      <Navigation />
      <main className="container mx-auto max-w-xl px-4 py-8">
        <Link
          href="/dashboard"
          className="text-sm text-orange-600 hover:text-orange-500"
        >
          &larr; Back to Dashboard
        </Link>
        <div className="ui-card mt-3 border-t-4 border-t-primary p-4 sm:p-6">
          <p className="ui-eyebrow mb-1">Preseason / League invitation</p>
          <h1 className="mb-2 text-3xl font-extrabold">Join a League</h1>
          <p className="text-gray-600 dark:text-gray-400 mb-6">
            {leagueName && code === initialCode ? `You’ve been invited to join ${leagueName}.` : "Enter the invite code from your commissioner."}
          </p>
          {error && (
            <div role="alert" className="mb-4 rounded border border-red-300 bg-red-50 px-4 py-3 text-red-700">
              {error}
              {joinedId && (
                <Link href={`/leagues/${joinedId}/overview`} className="ml-2 font-medium underline">
                  Open league overview
                </Link>
              )}
            </div>
          )}
          <form onSubmit={submit} className="space-y-4">
            <label className="block">
              <span className="font-medium">Invite code</span>
              <input
                value={code}
                onChange={(event) => {
                  setCode(event.target.value.toUpperCase());
                  setError("");
                  setJoinedId(undefined);
                  setBlockedCode("");
                }}
                required
                maxLength={8}
                className="ui-input mt-1"
              />
              {fieldError("code") && (
                <span className="text-sm text-red-600">
                  {fieldError("code")}
                </span>
              )}
            </label>
            <label className="block">
              <span className="font-medium">Team name</span>
              <input
                value={teamName}
                onChange={(event) => setTeamName(event.target.value)}
                required
                className="ui-input mt-1"
              />
              {fieldError("teamName") && (
                <span className="text-sm text-red-600">
                  {fieldError("teamName")}
                </span>
              )}
            </label>
            <button
              disabled={submitting || !!joinedId || code === blockedCode}
              className="ui-button ui-button-primary w-full"
            >
              {submitting ? "Joining..." : "Join League"}
            </button>
          </form>
          <p className="mt-5 text-center text-sm text-gray-600 dark:text-gray-400">
            Need to start your own league?{" "}
            <Link
              href="/leagues/create"
              className="text-orange-600 hover:text-orange-500"
            >
              Create one
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
