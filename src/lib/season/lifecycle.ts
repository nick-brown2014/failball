import type { DraftStatus } from "@prisma/client";

export const LEAGUE_PHASE_LABELS = {
  PRESEASON: "Preseason",
  DRAFTING: "Drafting",
  IN_SEASON: "In season",
  PLAYOFFS: "Playoffs",
  COMPLETE: "Complete",
} as const;

export type LeaguePhase = keyof typeof LEAGUE_PHASE_LABELS;

export function resolveLeaguePhase(input: {
  draftStatus?: DraftStatus;
  regularSeasonStarted: boolean;
  playoffBracketExists: boolean;
  playoffsComplete: boolean;
}): LeaguePhase {
  if (input.playoffsComplete) return "COMPLETE";
  if (input.playoffBracketExists) return "PLAYOFFS";
  if (input.regularSeasonStarted) return "IN_SEASON";
  if (input.draftStatus === "IN_PROGRESS" || input.draftStatus === "PAUSED") return "DRAFTING";
  return "PRESEASON";
}
