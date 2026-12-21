"use client";

import Link from "next/link";
import type {
  PlayoffBracket,
  PlayoffBracketRound,
  PlayoffTeamRef,
} from "@/lib/schedule/playoffs";

export interface PlayoffFormatSettings {
  playoffTeams: number;
  playoffStartWeek: number;
  playoffReseed: boolean;
  playoffConsolation: boolean;
  championshipWeeks: number;
  byes: number;
}

function roundLabel(round: PlayoffBracketRound): string {
  switch (round.playoffRound) {
    case "WILDCARD":
      return "Wildcard";
    case "SEMIFINAL":
      return "Semifinals";
    case "CHAMPIONSHIP":
      return "Championship";
    case "THIRD_PLACE":
      return "Third Place";
    default:
      return "Consolation";
  }
}

function weekLabel(round: PlayoffBracketRound): string {
  const weeks = round.weeks ?? [round.week];
  const first = weeks[0];
  const last = weeks[weeks.length - 1];
  return first === last ? `W${first}` : `W${first}\u2013${last}`;
}

function formatSubtitle(settings: PlayoffFormatSettings): string {
  const parts = [`Top ${settings.playoffTeams} teams`];
  parts.push(
    settings.byes > 0
      ? `${settings.byes} bye${settings.byes === 1 ? "" : "s"}`
      : "no byes",
  );
  parts.push(settings.playoffReseed ? "reseeded each round" : "fixed bracket");
  if (settings.championshipWeeks === 2) parts.push("two-week championship");
  if (settings.playoffConsolation) parts.push("consolation bracket");
  return parts.join(" \u00b7 ");
}

export default function PlayoffBracketView({
  leagueId,
  bracket,
  settings,
}: {
  leagueId: string;
  bracket: PlayoffBracket;
  settings: PlayoffFormatSettings | null;
}) {
  const consolationRounds = bracket.rounds.filter(
    (round) => round.bracket === "CONSOLATION",
  );
  const playoffRounds = bracket.rounds.filter(
    (round) => round.bracket !== "CONSOLATION",
  );
  const consolationBaseWeek = consolationRounds[0]?.week ?? 0;
  const consolationIndex = new Map<PlayoffBracketRound, number>(
    consolationRounds.map((round, index) => [round, index + 1]),
  );

  return (
    <div className="min-w-0">
      {settings && (
        <p className="mb-4 text-sm text-muted">
          {formatSubtitle(settings)}
        </p>
      )}
      <div className="space-y-4">
        {[playoffRounds, consolationRounds].filter((rounds) => rounds.length > 0).map((rounds) => (
          <div
            key={rounds[0].bracket}
            className="grid min-w-0 gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr))]"
          >
          {rounds.map((round) => (
            <div
              key={`${round.bracket}-${round.playoffRound}-${round.week}`}
              className="min-w-0 rounded-lg border bg-subtle/45 p-2.5"
            >
              <h3 className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 px-1 text-sm font-bold">
                {round.bracket === "CONSOLATION"
                  ? consolationRounds.length > 1
                    ? `Consolation \u00b7 Round ${consolationIndex.get(round) ?? round.week - consolationBaseWeek + 1}`
                    : "Consolation"
                  : roundLabel(round)}
                {" "}
                <span className="text-xs font-medium tabular-nums text-muted">
                  {weekLabel(round)}
                </span>
              </h3>
              <div className="space-y-2">
                {round.games.map((game) => {
                  const teamRow = (team: PlayoffTeamRef, score: number | null) => (
                    <div
                      key={team.id}
                      className={`flex items-center justify-between gap-2 ${
                        game.winnerId === team.id
                          ? "font-bold text-turf"
                          : ""
                      }`}
                    >
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        <span className="mr-1 text-xs tabular-nums text-muted">
                          ({team.seed ?? "\u2014"})
                        </span>
                        {team.name}
                      </span>
                      <span className="shrink-0 tabular-nums">{score == null ? "\u2014" : score.toFixed(1)}</span>
                    </div>
                  );
                  return (
                    <Link
                      key={game.id}
                      href={`/leagues/${leagueId}/matchups/${game.id}`}
                      className={`block rounded-md border bg-surface px-2.5 py-2 text-sm hover:border-link ${
                        game.playoffRound === "CHAMPIONSHIP" && game.winnerId
                          ? "border-turf"
                          : "border-line"
                      }`}
                    >
                      {teamRow(game.awayTeam, game.awayScore)}
                      {teamRow(game.homeTeam, game.homeScore)}
                      <p className="ui-badge mt-2" data-tone={game.isComplete ? "final" : game.homeScore != null || game.awayScore != null ? "provisional" : "scheduled"}>
                        {game.isComplete
                          ? game.weeks.length > 1
                            ? "Final (aggregate)"
                            : "Final"
                          : game.homeScore != null || game.awayScore != null
                            ? "In progress"
                            : "Not played"}
                      </p>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
          </div>
        ))}
      </div>
      {(bracket.champion || bracket.thirdPlaceWinner || bracket.consolationWinner) && (
        <div className="mt-4 flex flex-wrap gap-3 border-t pt-4 text-sm [overflow-wrap:anywhere]">
          {bracket.champion && (
            <p className="ui-badge" data-tone="final">
              Champion: {bracket.champion.name}
            </p>
          )}
          {bracket.thirdPlaceWinner && (
            <p className="text-muted">
              Third place: {bracket.thirdPlaceWinner.name}
            </p>
          )}
          {bracket.consolationWinner && (
            <p className="text-muted">
              Consolation winner: {bracket.consolationWinner.name}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
