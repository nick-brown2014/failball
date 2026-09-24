import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { deriveSeasonSeeds } from "@/lib/schedule/playoffs";
import { generateSchedule, getSchedule, ScheduleError } from "@/lib/schedule/service";
import {
  divisionWinnerIds,
  groupStandingsByDivision,
  sortStandings,
} from "@/lib/schedule/standings";

async function getMembership(leagueId: string, email: string) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (!user) return { user: null, membership: null };
  const membership = await prisma.leagueMembership.findUnique({
    where: { userId_leagueId: { userId: user.id, leagueId } },
    select: { role: true },
  });
  return { user, membership };
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "You must be logged in to view the schedule", code: "UNAUTHORIZED" },
        { status: 401 },
      );
    }

    const { id } = await params;
    const league = await prisma.league.findUnique({
      where: { id },
      select: {
        id: true,
        season: true,
        settings: {
          select: {
            regularSeasonWeeks: true,
            playoffStartWeek: true,
            playoffTeams: true,
            divisionWinnersTopSeeds: true,
          },
        },
        divisions: {
          select: { id: true, name: true },
          orderBy: [{ order: "asc" }, { createdAt: "asc" }],
        },
        teams: {
          select: {
            id: true,
            name: true,
            wins: true,
            losses: true,
            ties: true,
            pointsFor: true,
            pointsAgainst: true,
            divisionId: true,
            user: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });
    if (!league) {
      return NextResponse.json(
        { error: "League not found", code: "NOT_FOUND" },
        { status: 404 },
      );
    }

    const { membership } = await getMembership(id, session.user.email);
    if (!membership) {
      return NextResponse.json(
        { error: "You are not a member of this league", code: "FORBIDDEN" },
        { status: 403 },
      );
    }

    const weeks = await getSchedule({ leagueId: id, season: league.season });
    const regularSeasonMatchups = weeks.flatMap((week) =>
      week.matchups.filter((matchup) => !matchup.isPlayoff).map((matchup) => ({
        homeTeamId: matchup.homeTeam.id,
        awayTeamId: matchup.awayTeam.id,
        homeScore: matchup.homeScore,
        awayScore: matchup.awayScore,
        isComplete: matchup.isComplete,
      })),
    );

    const teams = league.teams.map((team) => ({
        teamId: team.id,
        name: team.name,
        wins: team.wins,
        losses: team.losses,
        ties: team.ties,
        pointsFor: Number(team.pointsFor),
        pointsAgainst: Number(team.pointsAgainst),
        divisionId: team.divisionId,
        user: team.user,
    }));
    const standings = sortStandings(teams, regularSeasonMatchups)
      .map((team, index) => ({ ...team, rank: index + 1 }));
    const playoffTeams = league.settings?.playoffTeams ?? 6;
    const playoffSeeds = new Map(deriveSeasonSeeds({
      teams,
      regularSeasonMatchups,
      divisionWinnersTopSeeds: league.settings?.divisionWinnersTopSeeds ?? true,
    }).slice(0, playoffTeams).map(({ teamId, seed }) => [teamId, seed]));

    const winners = divisionWinnerIds(standings);
    const rankedStandings = standings.map((team) => ({
      ...team,
      isDivisionWinner: winners.has(team.teamId),
      playoffSeed: playoffSeeds.get(team.teamId) ?? null,
    }));
    const divisionNames = new Map(league.divisions.map((d) => [d.id, d.name]));
    const divisionStandings = groupStandingsByDivision(
      rankedStandings,
      league.divisions.map((d) => d.id),
    ).map((group) => ({
      divisionId: group.divisionId,
      name: group.divisionId ? divisionNames.get(group.divisionId) ?? "Division" : null,
      teams: group.teams,
    }));

    return NextResponse.json({
      season: league.season,
      regularSeasonWeeks: league.settings?.regularSeasonWeeks ?? 14,
      playoffTeams,
      weeks,
      standings: rankedStandings,
      divisions: league.divisions,
      divisionStandings,
      role: membership.role,
    });
  } catch (error) {
    console.error("Get league schedule error:", error);
    return NextResponse.json(
      { error: "An error occurred while fetching the schedule", code: "INTERNAL_ERROR" },
      { status: 500 },
    );
  }
}

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json(
        {
          error: "You must be logged in to generate the schedule",
          code: "UNAUTHORIZED",
        },
        { status: 401 },
      );
    }

    const { id } = await params;
    const league = await prisma.league.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!league) {
      return NextResponse.json(
        { error: "League not found", code: "NOT_FOUND" },
        { status: 404 },
      );
    }

    const { membership } = await getMembership(id, session.user.email);
    if (membership?.role !== "COMMISSIONER") {
      return NextResponse.json(
        {
          error: "Only the commissioner can generate the schedule",
          code: "FORBIDDEN",
        },
        { status: 403 },
      );
    }

    const result = await generateSchedule({ leagueId: id });
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (error) {
    if (error instanceof ScheduleError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 409 },
      );
    }
    console.error("Generate league schedule error:", error);
    return NextResponse.json(
      {
        error: "An error occurred while generating the schedule",
        code: "INTERNAL_ERROR",
      },
      { status: 500 },
    );
  }
}
