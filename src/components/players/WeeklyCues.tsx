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
      <span className="weekly-healthy" data-testid="injury-pill">
        Healthy
      </span>
    );
  }
  const upper = status.toUpperCase();
  const severe = upper.includes("OUT") || upper.includes("IR") || upper.includes("DOUBT");
  return (
    <span
      data-testid="injury-pill"
      className="weekly-cue"
      data-tone={severe ? "danger" : "provisional"}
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
        className="weekly-cue" data-tone="provisional"
      >
        BYE
      </span>
    );
  }
  if (cue.gameStatus === "IN_PROGRESS") {
    return (
      <span
        data-testid="kickoff-badge"
        className="weekly-cue" data-tone="final"
      >
        LIVE {cue.opponent ?? ""}
      </span>
    );
  }
  if (cue.gameStatus === "FINAL") {
    return (
      <span
        data-testid="kickoff-badge"
        className="weekly-cue" data-tone="scheduled"
      >
        FINAL {cue.opponent ?? ""}
      </span>
    );
  }
  if (cue.kickoff) {
    return (
      <span
        data-testid="kickoff-badge"
        className="weekly-cue" data-tone="scheduled"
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
      <span className="weekly-healthy score" data-testid="projection-badge">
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
    <div className="weekly-projection" data-testid="projection-badge">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="score text-sm font-semibold text-link">
          {projection.points.toFixed(2)} proj
        </span>
        {!compact && (
          <span
            className="weekly-cue"
            data-tone={projection.freshness === "fresh" ? "final" : projection.freshness === "stale" ? "provisional" : "scheduled"}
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
            className="weekly-breakdown-toggle"
          >
            {open ? "Hide breakdown" : "Breakdown"}
          </button>
        )}
      </div>

      {open && (
        <div
          className="weekly-breakdown"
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
