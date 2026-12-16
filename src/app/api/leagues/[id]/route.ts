import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { getFinalPlayoffGameAt } from "@/lib/season/leagueSeason";
import { resolveActiveSeason } from "@/lib/season/activeSeason";
import { resolveLeaguePhase } from "@/lib/season/lifecycle";
import { checkPlayoffsComplete } from "@/lib/history/seasonRecords";
import { getPlayoffBracket } from "@/lib/schedule/playoffs";
import type { LeagueOnboarding } from "@/lib/leagueOnboarding";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "You must be logged in to view this league", code: "UNAUTHORIZED" },
        { status: 401 }
      );
    }

    const { id } = await params;
    const league = await prisma.league.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        season: true,
        maxTeams: true,
        isActive: true,
        isPublic: true,
        createdAt: true,
        createdBy: { select: { id: true, name: true, email: true } },
        settings: true,
        memberships: {
          select: {
            id: true,
            role: true,
            joinedAt: true,
            user: { select: { id: true, name: true, email: true } },
          },
          orderBy: { joinedAt: "asc" },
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
          orderBy: [{ wins: "desc" }, { pointsFor: "desc" }],
        },
        divisions: {
          select: { id: true, name: true, order: true },
          orderBy: [{ order: "asc" }, { createdAt: "asc" }],
        },
      },
    });

    if (!league) {
      return NextResponse.json(
        { error: "League not found", code: "NOT_FOUND" },
        { status: 404 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      select: { id: true },
    });

    if (!user) {
      return NextResponse.json(
        { error: "User not found", code: "USER_NOT_FOUND" },
        { status: 404 }
      );
    }

    const membership = league.memberships.find(({ user: member }) => member.id === user.id);
    if (!membership) {
      return NextResponse.json(
        { error: "You are not a member of this league", code: "FORBIDDEN" },
        { status: 403 }
      );
    }

    const now = new Date();
    const [bracket, firstKickoff, draft, activeInvite, team, firstCompletedMatchup] = await Promise.all([
      getPlayoffBracket({ leagueId: id, season: league.season }),
      prisma.game.findFirst({
        where: { season: league.season, week: 1, kickoff: { lte: now } },
        select: { id: true },
      }),
      prisma.draft.findFirst({
        where: { leagueId: id },
        orderBy: { createdAt: "desc" },
        select: { status: true, scheduledAt: true, _count: { select: { draftOrder: true } } },
      }),
      membership.role === "COMMISSIONER" ? prisma.leagueInvite.findFirst({
        where: {
          leagueId: id,
          AND: [
            { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
            { OR: [{ maxUses: null }, { usedCount: { lt: prisma.leagueInvite.fields.maxUses } }] },
          ],
        },
        select: { id: true },
      }) : null,
      membership.role === "MEMBER" ? prisma.team.findUnique({
        where: { userId_leagueId: { userId: user.id, leagueId: id } },
        select: { lineupSetSeason: true },
      }) : null,
      prisma.matchup.findFirst({
        where: { leagueId: id, season: league.season, isComplete: true },
        select: { id: true },
      }),
    ]);
    const playoffsComplete = checkPlayoffsComplete(bracket).complete;
    const phase = resolveLeaguePhase({
      draftStatus: draft?.status,
      regularSeasonStarted: !!firstKickoff || !!firstCompletedMatchup,
      playoffBracketExists: !!bracket,
      playoffsComplete,
    });
    const activeSeason = resolveActiveSeason({
      leagueSeason: league.season,
      finalPlayoffGameAt: playoffsComplete ? await getFinalPlayoffGameAt(id, league.season) : null,
      now,
    });
    const onboarding: LeagueOnboarding | null = firstCompletedMatchup ? null : {
      hasInvite: !!activeInvite,
      draft: draft ? {
        status: draft.status, scheduledAt: draft.scheduledAt?.toISOString() ?? null, orderSize: draft._count.draftOrder,
      } : null,
      lineupSet: team?.lineupSetSeason === league.season,
    };

    return NextResponse.json({
      league,
      role: membership.role,
      userId: user.id,
      activeSeason,
      phase,
      canRollOver: membership.role === "COMMISSIONER" && playoffsComplete && league.teams.length > 0,
      onboarding,
    });
  } catch (error) {
    console.error("Get league error:", error);
    return NextResponse.json(
      { error: "An error occurred while fetching the league", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
