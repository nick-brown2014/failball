import { Position } from "@prisma/client";
import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { searchPlayers, toRosterablePosition } from "@/lib/players";
import prisma from "@/lib/prisma";
import { acquisitionEligibility, WAIVER_TIME_ZONE } from "@/lib/waivers/policy";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "You must be logged in to view free agents", code: "UNAUTHORIZED" },
        { status: 401 },
      );
    }

    const { id } = await params;
    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      select: { id: true },
    });

    if (!user) {
      return NextResponse.json(
        { error: "User not found", code: "USER_NOT_FOUND" },
        { status: 404 },
      );
    }

    const membership = await prisma.leagueMembership.findUnique({
      where: { userId_leagueId: { userId: user.id, leagueId: id } },
      select: { role: true },
    });

    if (!membership) {
      return NextResponse.json(
        { error: "You are not a member of this league", code: "FORBIDDEN" },
        { status: 403 },
      );
    }

    const q = request.nextUrl.searchParams.get("q");
    const position = request.nextUrl.searchParams.get("position");
    const page = Math.max(
      1,
      Number(request.nextUrl.searchParams.get("page") ?? 1) || 1,
    );
    const limit = Math.min(
      100,
      Math.max(1, Number(request.nextUrl.searchParams.get("limit") ?? 25) || 25),
    );

    if (position && !toRosterablePosition(position)) {
      return NextResponse.json(
        {
          error: `Position must be one of ${Object.values(Position)
            .filter((value) => value !== Position.FLEX)
            .join(", ")}`,
          code: "VALIDATION_ERROR",
        },
        { status: 400 },
      );
    }

    const onlyWaivers = request.nextUrl.searchParams.get("onWaivers") === "1";
    const [rostered, league] = await Promise.all([
      prisma.rosterSlot.findMany({
        where: { team: { leagueId: id } },
        select: { externalPlayerId: true },
      }),
      prisma.league.findUniqueOrThrow({
        where: { id },
        select: { season: true, settings: { select: { waiverProcessDay: true } } },
      }),
    ]);
    const result = await searchPlayers({
      q,
      position,
      ...(onlyWaivers ? { limit: Number.MAX_SAFE_INTEGER } : { page, limit }),
      excludePlayerIds: new Set(rostered.map((slot) => slot.externalPlayerId)),
    });
    const eligibility = await acquisitionEligibility(prisma, {
      leagueId: id,
      season: league.season,
      processDay: league.settings?.waiverProcessDay ?? 3,
      players: new Map(result.players.map((player) => [player.externalPlayerId, player])),
    });
    const players = result.players.flatMap((player) => {
      const state = eligibility.get(player.externalPlayerId)!;
      return state.ownerTeamId || (onlyWaivers && !state.claimsOpen)
        ? []
        : [{ ...player, eligibility: state }];
    });

    return NextResponse.json({
      players: onlyWaivers ? players.slice((page - 1) * limit, page * limit) : players,
      page,
      limit,
      total: onlyWaivers ? players.length : result.total,
      hasMore: onlyWaivers ? page * limit < players.length : result.hasMore,
      timeZone: WAIVER_TIME_ZONE,
    });
  } catch (error) {
    console.error("Get free agents error:", error);
    return NextResponse.json(
      { error: "An error occurred while fetching free agents", code: "INTERNAL_ERROR" },
      { status: 500 },
    );
  }
}
