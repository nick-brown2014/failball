"use client";

import { useState } from "react";
import type {
  WeeklyPlayerCue,
  WeeklyProjectionSummary,
} from "@/lib/projections/weekly";

export function humanizeScoringField(field: string): string {
  const words = field
    .replace(/([A-Z])/g, " $1")
    .replace(/([A-Za-z])(\d)/g, "$1 $2")
    .replace(/(\d)([A-Za-z])/g, "$1 $2")
    .trim()
    .split(/\s+/);
  return words
    .map((word) => {
      const lower = word.toLowerCase();
      if (["qb", "rb", "pc", "st", "def"].includes(lower)) return lower.toUpperCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

export function formatKickoffTime(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatFreshnessTimestamp(iso: string | null): string {
  if (!iso) return "No sync timestamp";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown freshness";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function InjuryPill({ status }: { status: string | null | undefined }) {
  if (!status) {
    return (
      <span className="text-xs text-gray-400" data-testid="injury-pill">
        Healthy
      </span>
    );
  }
  const upper = status.toUpperCase();
  const severe = upper.includes("OUT") || upper.includes("IR") || upper.includes("DOUBT");
  return (
    <span
      data-testid="injury-pill"
      className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${
        severe
          ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
          : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
      }`}
    >
      {status}
    </span>
  );
}

export function KickoffByeBadge({ cue }: { cue: WeeklyPlayerCue | null | undefined }) {
  if (!cue) return null;
  if (cue.isBye || cue.gameStatus === "BYE") {
    return (
      <span
        data-testid="bye-badge"
        className="inline-flex items-center rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
      >
        BYE
      </span>
    );
  }
  if (cue.gameStatus === "IN_PROGRESS") {
    return (
      <span
        data-testid="kickoff-badge"
        className="inline-flex items-center rounded bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800 dark:bg-green-900/40 dark:text-green-300"
      >
        LIVE {cue.opponent ?? ""}
      </span>
    );
  }
  if (cue.gameStatus === "FINAL") {
    return (
      <span
        data-testid="kickoff-badge"
        className="inline-flex items-center rounded bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-gray-700 dark:text-gray-300"
      >
        FINAL {cue.opponent ?? ""}
      </span>
    );
  }
  if (cue.kickoff) {
    return (
      <span
        data-testid="kickoff-badge"
        className="inline-flex items-center rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700 dark:bg-slate-700 dark:text-slate-200"
      >
        {cue.opponent ? `${cue.opponent} · ` : ""}
        {formatKickoffTime(cue.kickoff)}
      </span>
    );
  }
  return null;
}

export function ProjectionBadge({
  projection,
  compact = false,
}: {
  projection: WeeklyProjectionSummary | null | undefined;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);

  if (!projection || projection.points == null) {
    return (
      <span className="text-xs text-gray-400" data-testid="projection-badge">
        Proj —
      </span>
    );
  }

  const freshnessLabel =
    projection.freshness === "fresh"
      ? "Fresh"
      : projection.freshness === "stale"
        ? "Stale"
        : "No sync";

  const grainLabel =
    projection.grain === "BYE"
      ? "Bye week"
      : projection.grain === "WEEKLY"
        ? "Weekly Failball proj"
        : "Season avg Failball proj";

  const hasDetails =
    projection.breakdown.length > 0 ||
    projection.unprojectedFields.length > 0 ||
    projection.estimatedFields.length > 0 ||
    projection.updatedAt != null;

  return (
    <div className="inline-block text-left" data-testid="projection-badge">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-orange-600 dark:text-orange-400">
          {projection.points.toFixed(2)} proj
        </span>
        {!compact && (
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium uppercase ${
              projection.freshness === "fresh"
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
                : projection.freshness === "stale"
                  ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                  : "bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300"
            }`}
            title={formatFreshnessTimestamp(projection.updatedAt)}
          >
            {freshnessLabel}
          </span>
        )}
        {hasDetails && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setOpen((value) => !value);
            }}
            aria-expanded={open}
            className="text-xs text-orange-600 underline hover:text-orange-500"
          >
            {open ? "Hide breakdown" : "Breakdown"}
          </button>
        )}
      </div>

      {open && (
        <div
          className="mt-2 rounded border border-gray-200 bg-gray-50 p-2.5 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-900/60 dark:text-gray-200"
          data-testid="projection-breakdown"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-1.5 dark:border-gray-700">
            <span className="font-semibold">{grainLabel}</span>
            <span className="text-[11px] text-gray-500 dark:text-gray-400">
              {projection.source} · {freshnessLabel} (
              {formatFreshnessTimestamp(projection.updatedAt)})
            </span>
          </div>
          {projection.seasonTotalPoints != null && (
            <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">
              Season Failball proj: {projection.seasonTotalPoints.toFixed(2)} pts
              {projection.basis ? ` · Basis: ${projection.basis.toLowerCase().replace("_", " ")}` : ""}
              {projection.confidence === "LOW" ? " · Low confidence" : ""}
            </p>
          )}
          {projection.breakdown.length > 0 ? (
            <ul className="mt-1.5 space-y-1">
              {projection.breakdown.slice(0, 6).map((entry) => (
                <li
                  key={`${entry.field}-${entry.count}`}
                  className="flex items-center justify-between gap-3"
                >
                  <span>
                    {humanizeScoringField(entry.field)}: {entry.count.toFixed(2)} ×{" "}
                    {entry.pointsPer.toFixed(2)}
                  </span>
                  <span className="font-medium">
                    {entry.points >= 0 ? `+${entry.points.toFixed(2)}` : entry.points.toFixed(2)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1.5 text-gray-500">
              {projection.grain === "BYE"
                ? "Player is on a bye this week."
                : "No translated stat breakdown available."}
            </p>
          )}
          {projection.unprojectedFields.length > 0 && (
            <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">
              Not in feed (scored 0): {projection.unprojectedFields.map(humanizeScoringField).join(", ")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
