"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { playoffByes } from "@/lib/schedule/playoffFormat";

interface ValidationError {
  field: string;
  message: string;
}

const groups = [
  {
    title: "Roster Configuration",
    fields: [
      "rosterSize",
      "benchSize",
      "qbSlots",
      "rbSlots",
      "wrSlots",
      "teSlots",
      "flexSlots",
      "stSlots",
      "defSlots",
      "irSlots",
    ],
  },
  {
    title: "Season Configuration",
    fields: [
      "maxTeams",
      "regularSeasonWeeks",
      "playoffTeams",
      "playoffStartWeek",
      "championshipWeeks",
      "playoffReseed",
      "playoffConsolation",
      "divisionWinnersTopSeeds",
      "tradeDeadlineWeek",
    ],
  },
  {
    title: "Waivers",
    fields: ["waiverProcessDay", "waiverType"],
  },
  {
    title: "QB Scoring",
    fields: [
      "qbIncompletion",
      "qbInterception",
      "qbSack",
      "qbScramble",
      "qbFumble",
      "qbTouchdown",
    ],
  },
  {
    title: "RB Scoring",
    fields: [
      "rbNegativeRun",
      "rbNeutralRun",
      "rbSuccessfulRun",
      "rbExplosiveRun",
      "rbFumble",
      "rbTouchdown",
    ],
  },
  {
    title: "Pass-Catcher Scoring",
    fields: [
      "pcIncompleteTarget",
      "pcDrop",
      "pcRouteNotTargeted",
      "pcNegativeCatch",
      "pcNeutralCatch",
      "pcSuccessfulCatch",
      "pcExplosiveCatch",
      "pcFumble",
      "pcTouchdown",
    ],
  },
  {
    title: "Defense Scoring",
    fields: [
      "defTouchdownAllowed",
      "defFieldGoalAllowed",
      "defYardsAllowed0to100",
      "defYardsAllowed100to200",
      "defYardsAllowed200to300",
      "defYardsAllowed300to400",
      "defYardsAllowed400to500",
      "defYardsAllowed500plus",
      "defSack",
      "defSafety",
      "defInterception",
      "defFumbleRecovery",
      "defPickSix",
      "defFumbleReturnTd",
    ],
  },
  {
    title: "Special-Teams Scoring",
    fields: [
      "stMissedExtraPoint",
      "stMissedFieldGoal",
      "stMadeFieldGoalUnder50",
      "stMadeFieldGoalOver50",
      "stKickoffReturnTd",
      "stKickoffMuffed",
      "stKickoffStuffed",
      "stPuntReturnTd",
      "stPuntMuffed",
      "stPuntStuffed",
      "stPuntTouchback",
      "stPuntBlocked",
      "stOnsideKickFail",
      "stPenaltyExtendDrive",
    ],
  },
];

const integerFields = new Set([
  "rosterSize",
  "benchSize",
  "qbSlots",
  "rbSlots",
  "wrSlots",
  "teSlots",
  "flexSlots",
  "stSlots",
  "defSlots",
  "irSlots",
  "maxTeams",
  "regularSeasonWeeks",
  "playoffTeams",
  "playoffStartWeek",
  "championshipWeeks",
  "tradeDeadlineWeek",
  "waiverProcessDay",
]);

const booleanFields = new Set(["playoffReseed", "playoffConsolation", "divisionWinnersTopSeeds"]);

const labels: Record<string, string> = {};
for (const group of groups) {
  for (const field of group.fields) {
    labels[field] = field
      .replace(/([A-Z])/g, " $1")
      .replace(/^./, (value) => value.toUpperCase());
  }
}
Object.assign(labels, {
  maxTeams: "Number of teams (4\u201320)",
  playoffTeams: "Playoff teams (2\u20138)",
  playoffReseed: "Reseed after each round",
  playoffConsolation: "Consolation bracket",
  championshipWeeks: "Championship weeks (1\u20132)",
  divisionWinnersTopSeeds: "Division Winners Get Top Seeds",
});

const isSpecialField = (field: string) =>
  field === "waiverType" || booleanFields.has(field);

function fieldToString(field: string, value: unknown): string {
  if (field === "waiverType") return String(value);
  if (booleanFields.has(field)) return value ? "true" : "false";
  return String(parseFloat(String(value)));
}

export default function LeagueSettingsPage() {
  const params = useParams<{ id: string }>();
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [role, setRole] = useState("");
  const [teamCount, setTeamCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    fetch(`/api/leagues/${params.id}/settings`)
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Unable to load settings");
        }

        setRole(data.role);
        setTeamCount(typeof data.teamCount === "number" ? data.teamCount : null);
        const values: Record<string, string> = {};
        for (const group of groups) {
          for (const field of group.fields) {
            values[field] = fieldToString(field, data.settings[field]);
          }
        }
        setSettings(values);
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, [params.id]);

  const updateField = (field: string, value: string) => {
    setSettings({ ...settings, [field]: value });
    setFieldErrors({ ...fieldErrors, [field]: "" });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    setFieldErrors({});

    const emptyFields = groups
      .flatMap((group) => group.fields)
      .filter((field) => !isSpecialField(field) && !settings[field]?.trim());

    if (emptyFields.length > 0) {
      const emptyErrors: Record<string, string> = {};
      for (const field of emptyFields) {
        emptyErrors[field] = "This field is required";
      }
      setFieldErrors(emptyErrors);
      setError("Please complete all settings before saving.");
      setSaving(false);
      return;
    }

    const body: Record<string, string | number | boolean> = {};
    for (const group of groups) {
      for (const field of group.fields) {
        body[field] =
          field === "waiverType"
            ? settings[field]
            : booleanFields.has(field)
              ? settings[field] === "true"
              : Number(settings[field]);
      }
    }

    try {
      const response = await fetch(`/api/leagues/${params.id}/settings`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      const data = await response.json();

      if (!response.ok) {
        setError(data.error || "Unable to save settings");
        const details: ValidationError[] = data.details || [];
        const nextFieldErrors: Record<string, string> = {};
        for (const detail of details) {
          nextFieldErrors[detail.field] = detail.message;
        }
        setFieldErrors(nextFieldErrors);
        return;
      }

      setSuccess("Settings saved successfully.");
      setTeamCount(typeof data.teamCount === "number" ? data.teamCount : teamCount);
      const values: Record<string, string> = {};
      for (const group of groups) {
        for (const field of group.fields) {
          values[field] = fieldToString(field, data.settings[field]);
        }
      }
      setSettings(values);
    } catch {
      setError("An error occurred while saving settings");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        Loading...
      </div>
    );
  }

  if (error && Object.keys(settings).length === 0) {
    return (
      <div className="font-sans min-h-screen">
        <main className="container mx-auto max-w-3xl px-4 py-12 text-center">
          <h1 className="text-2xl font-bold mb-4">
            Unable to Load Settings
          </h1>
          <p className="text-red-600 mb-4">{error}</p>
          <Link href={`/leagues/${params.id}/overview`} className="text-orange-600">
            Return to league
          </Link>
        </main>
      </div>
    );
  }

  return (
    <div className="font-sans min-h-screen">
      <main className="mx-auto max-w-5xl px-4 py-5 sm:py-8">
        <Link
          href={`/leagues/${params.id}/overview`}
          className="ui-button ui-button-ghost mb-2 -ml-4"
        >
          &larr; Back to League
        </Link>
        <header className="ui-card mb-5 border-l-4 border-l-primary p-4 sm:p-6">
          <p className="ui-eyebrow">The league office / Configuration</p>
          <h1 className="mt-1 text-3xl font-extrabold sm:text-4xl">League Settings</h1>
          <p className="mt-2 text-sm text-muted">
            {role === "COMMISSIONER" ? "Manage the season format, roster rules, and scoring." : "Only the commissioner can change league settings."}
          </p>
        </header>
        {success && (
          <div className="mb-4 rounded border border-green-300 bg-green-50 px-4 py-3 text-green-700">
            {success}
          </div>
        )}
        {error && (
          <div className="mb-4 rounded border border-red-300 bg-red-50 px-4 py-3 text-red-700">
            {error}
          </div>
        )}
        <form onSubmit={submit} className="space-y-4">
          {groups.map((group) => (
            <section
              key={group.title}
              className="ui-card"
            >
              <h2 className="rounded-t-[var(--radius-card)] border-b bg-subtle/45 px-4 py-3 text-lg font-bold sm:px-6">{group.title}</h2>
              <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
                {group.fields.map((field) => (
                  <label key={field} className="block">
                    <span className="text-sm font-medium">
                      {labels[field]}
                    </span>
                    {field === "waiverType" ? (
                      <select
                        value={settings[field] || ""}
                        disabled={role !== "COMMISSIONER"}
                        onChange={(event) =>
                          updateField(field, event.target.value)
                        }
                        className="ui-input mt-1 disabled:bg-subtle"
                      >
                        <option value="ROLLING">Rolling</option>
                        <option value="FAAB">FAAB</option>
                        <option value="RESET_WEEKLY">Reset Weekly</option>
                      </select>
                    ) : booleanFields.has(field) ? (
                      <select
                        value={settings[field] || "false"}
                        disabled={role !== "COMMISSIONER"}
                        onChange={(event) =>
                          updateField(field, event.target.value)
                        }
                        className="ui-input mt-1 disabled:bg-subtle"
                      >
                        <option value="true">Yes</option>
                        <option value="false">No</option>
                      </select>
                    ) : (
                      <input
                        type="number"
                        step={integerFields.has(field) ? 1 : 0.01}
                        value={settings[field] || ""}
                        disabled={role !== "COMMISSIONER"}
                        onChange={(event) =>
                          updateField(field, event.target.value)
                        }
                        className="ui-input mt-1 tabular-nums disabled:bg-subtle"
                      />
                    )}
                    {field === "maxTeams" && teamCount !== null && (
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        {Number(settings[field]) < teamCount
                          ? `Can't be lower than the ${teamCount} teams already in the league`
                          : `${teamCount} of ${settings[field]} spots filled`}
                      </span>
                    )}
                    {field === "playoffTeams" && (
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        {(() => {
                          const count = Number(settings[field]);
                          if (!Number.isInteger(count) || count < 2) return null;
                          const byes = playoffByes(count);
                          return byes > 0
                            ? `Top ${byes} seed(s) get a first-round bye`
                            : "No first-round byes";
                        })()}
                      </span>
                    )}
                    {fieldErrors[field] && (
                      <span className="text-sm text-red-600">
                        {fieldErrors[field]}
                      </span>
                    )}
                  </label>
                ))}
              </div>
            </section>
          ))}
          {role === "COMMISSIONER" && (
            <button
              disabled={saving}
              className="ui-button ui-button-primary w-full sm:w-auto"
            >
              {saving ? "Saving..." : "Save Settings"}
            </button>
          )}
        </form>
      </main>
    </div>
  );
}
