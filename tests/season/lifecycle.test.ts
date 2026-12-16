import { describe, expect, it } from "vitest";
import { resolveLeaguePhase } from "@/lib/season/lifecycle";
import { playoffSpots, regularSeasonTotals, sortStandings, standingsStatus } from "@/lib/schedule/standings";

describe("league lifecycle", () => {
  const preseason = { regularSeasonStarted: false, playoffBracketExists: false, playoffsComplete: false };

  it("distinguishes preseason, paused drafts, kickoff, playoffs, and completion", () => {
    expect(resolveLeaguePhase({ ...preseason, draftStatus: "COMPLETED" })).toBe("PRESEASON");
    expect(resolveLeaguePhase({ ...preseason, draftStatus: "PAUSED" })).toBe("DRAFTING");
    expect(resolveLeaguePhase({ ...preseason, regularSeasonStarted: true })).toBe("IN_SEASON");
    expect(resolveLeaguePhase({ ...preseason, playoffBracketExists: true })).toBe("PLAYOFFS");
    expect(resolveLeaguePhase({ ...preseason, playoffBracketExists: true, playoffsComplete: true })).toBe("COMPLETE");
  });

  it("requires completed games to rank teams and all regular weeks to finalize standings", () => {
    expect(standingsStatus([{ week: 1, isComplete: false }], 2)).toBe("NOT_STARTED");
    expect(standingsStatus([{ week: 1, isComplete: true }], 2)).toBe("CURRENT");
    expect(standingsStatus([{ week: 1, isComplete: true }, { week: 2, isComplete: true }], 2)).toBe("FINAL");
  });

  it("distinguishes a projected spot from a guaranteed spot and uses completed games only", () => {
    const teams = ["a", "b", "c", "d"].map((teamId) => ({ teamId, name: teamId }));
    const firstWeek = [
      { week: 1, homeTeamId: "a", awayTeamId: "b", homeScore: 20, awayScore: 10, isComplete: true },
      { week: 1, homeTeamId: "c", awayTeamId: "d", homeScore: 15, awayScore: 9, isComplete: true },
    ];
    const matchups = [...firstWeek,
      { week: 2, homeTeamId: "a", awayTeamId: "c", homeScore: 200, awayScore: 300, isComplete: false },
      { week: 2, homeTeamId: "b", awayTeamId: "d", homeScore: 0, awayScore: 0, isComplete: false },
    ];
    const ranked = sortStandings(regularSeasonTotals(teams, matchups), matchups);
    expect(ranked[0]).toMatchObject({ teamId: "a", wins: 1, pointsFor: 20 });
    expect([...playoffSpots(ranked, matchups, 2, 2)]).toEqual([["a", "PROJECTED"], ["c", "PROJECTED"]]);
    expect([...playoffSpots(ranked, matchups, 2, 3)]).toEqual([["a", "PROJECTED"], ["c", "PROJECTED"], ["b", "PROJECTED"]]);
    const finished = matchups.map((matchup) => ({ ...matchup, isComplete: true }));
    expect([...playoffSpots(sortStandings(regularSeasonTotals(teams, finished), finished), finished, 2, 2)])
      .toEqual([["c", "CLINCHED"], ["a", "CLINCHED"]]);
  });

  it("accounts for a division winner displacing an overall leader", () => {
    const teams = ["a", "b", "c", "d"].map((teamId, index) => ({
      teamId, name: teamId, divisionId: index < 2 ? "east" : "west",
    }));
    const matchups = [
      { week: 1, homeTeamId: "a", awayTeamId: "c", homeScore: 20, awayScore: 10, isComplete: true },
      { week: 1, homeTeamId: "b", awayTeamId: "d", homeScore: 15, awayScore: 9, isComplete: true },
      { week: 2, homeTeamId: "a", awayTeamId: "d", homeScore: 25, awayScore: 8, isComplete: true },
      { week: 2, homeTeamId: "b", awayTeamId: "c", homeScore: 14, awayScore: 12, isComplete: true },
      { week: 3, homeTeamId: "a", awayTeamId: "b", homeScore: 17, awayScore: 13, isComplete: false },
      { week: 3, homeTeamId: "c", awayTeamId: "d", homeScore: 11, awayScore: 7, isComplete: false },
    ];
    const ranked = sortStandings(regularSeasonTotals(teams, matchups), matchups);
    expect([...playoffSpots(ranked, matchups, 3, 2)]).toEqual([["a", "CLINCHED"], ["b", "CLINCHED"]]);
    expect([...playoffSpots(ranked, matchups, 3, 2, true)]).toEqual([["a", "PROJECTED"], ["c", "PROJECTED"]]);
    const finished = matchups.map((matchup) => ({ ...matchup, isComplete: true }));
    expect([...playoffSpots(sortStandings(regularSeasonTotals(teams, finished), finished), finished, 3, 2, true)])
      .toEqual([["a", "CLINCHED"], ["c", "CLINCHED"]]);
  });
});
