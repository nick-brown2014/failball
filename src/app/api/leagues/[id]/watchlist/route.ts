import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getPlayerMap } from "@/lib/players";
import prisma from "@/lib/prisma";
import { getWeeklyPlayerContexts } from "@/lib/projections/weekly";
import { currentWeek } from "@/lib/schedule/currentWeek";
import { acquisitionEligibility, WAIVER_TIME_ZONE } from "@/lib/waivers/policy";

async function resolveLeagueMember(leagueId: string, email: string) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (!user) return { error: "User not found", code: "USER_NOT_FOUND", status: 404 as const };

  const membership = await prisma.leagueMembership.findUnique({
    where: { userId_leagueId: { userId: user.id, leagueId } },
    select: { role: true },
  });
  if (!membership) {
    return {
      error: "You are not a member of this league",
      code: "FORBIDDEN",
      status: 403 as const,
    };
  }
  return { userId: user.id, role: membership.role };
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "You must be logged in to view your watchlist", code: "UNAUTHORIZED" },
        { status: 401 },
      );
    }

    const { id: leagueId } = await params;
    const member = await resolveLeagueMember(leagueId, session.user.email);
    if ("error" in member) {
      return NextResponse.json(
        { error: member.error, code: member.code },
        { status: member.status },
      );
    }

    const [entries, league, playerMap] = await Promise.all([
      prisma.watchlistEntry.findMany({
        where: { userId: member.userId, leagueId },
        orderBy: { createdAt: "desc" },
        include: {
          player: {
            select: {
              externalPlayerId: true,
              fullName: true,
              position: true,
              nflTeam: true,
              injuryStatus: true,
            },
          },
        },
      }),
      prisma.league.findUniqueOrThrow({
        where: { id: leagueId },
        select: { season: true, settings: true },
      }),
      getPlayerMap(),
    ]);

    const week = await currentWeek(prisma, leagueId, league.season);
    const ids = entries.map((entry) => entry.externalPlayerId);
    const entryPlayersMap = new Map(
      entries.map((entry) => [
        entry.externalPlayerId,
        playerMap.get(entry.externalPlayerId) ?? {
          externalPlayerId: entry.player.externalPlayerId,
          fullName: entry.player.fullName,
          position: entry.player.position ?? "WR",
          nflTeam: entry.player.nflTeam,
          injuryStatus: entry.player.injuryStatus,
        },
      ]),
    );

    const [contexts, eligibility] = await Promise.all([
      getWeeklyPlayerContexts({
        leagueId,
        season: league.season,
        week,
        externalPlayerIds: ids,
        playerMap: entryPlayersMap,
        leagueSettings: league.settings as unknown as Record<string, unknown> | null,
      }),
      ids.length > 0
        ? acquisitionEligibility(prisma, {
            leagueId,
            season: league.season,
            processDay: league.settings?.waiverProcessDay ?? 3,
            players: entryPlayersMap,
          })
        : Promise.resolve(new Map()),
    ]);

    return NextResponse.json({
      week,
      season: league.season,
      timeZone: WAIVER_TIME_ZONE,
      entries: entries.map((entry) => {
        const player = entryPlayersMap.get(entry.externalPlayerId)!;
        const context = contexts.get(entry.externalPlayerId);
        return {
          id: entry.id,
          externalPlayerId: entry.externalPlayerId,
          note: entry.note,
          createdAt: entry.createdAt.toISOString(),
          player: {
            externalPlayerId: player.externalPlayerId,
            fullName: player.fullName,
            position: player.position,
            nflTeam: player.nflTeam,
            injuryStatus: player.injuryStatus,
          },
          cue: context?.cue ?? null,
          projection: context?.projection ?? null,
          eligibility: eligibility.get(entry.externalPlayerId) ?? null,
        };
      }),
    });
  } catch (error) {
    console.error("Get watchlist error:", error);
    return NextResponse.json(
      { error: "An error occurred while fetching watchlist", code: "INTERNAL_ERROR" },
      { status: 500 },
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "You must be logged in to update your watchlist", code: "UNAUTHORIZED" },
        { status: 401 },
      );
    }

    const { id: leagueId } = await params;
    const member = await resolveLeagueMember(leagueId, session.user.email);
    if ("error" in member) {
      return NextResponse.json(
        { error: member.error, code: member.code },
        { status: member.status },
      );
    }

    const body = (await request.json()) as {
      externalPlayerId?: unknown;
      note?: unknown;
    };
    const externalPlayerId =
      typeof body.externalPlayerId === "string" ? body.externalPlayerId.trim() : "";
    if (!externalPlayerId) {
      return NextResponse.json(
        { error: "externalPlayerId is required", code: "VALIDATION_ERROR" },
        { status: 400 },
      );
    }

    const player = await prisma.player.findUnique({
      where: { externalPlayerId },
      select: { externalPlayerId: true },
    });
    if (!player) {
      return NextResponse.json(
        { error: "Player not found", code: "PLAYER_NOT_FOUND" },
        { status: 404 },
      );
    }

    const note =
      typeof body.note === "string" ? body.note.trim().slice(0, 280) || null : undefined;

    const entry = await prisma.watchlistEntry.upsert({
      where: {
        userId_leagueId_externalPlayerId: {
          userId: member.userId,
          leagueId,
          externalPlayerId,
        },
      },
      create: {
        userId: member.userId,
        leagueId,
        externalPlayerId,
        note: note ?? null,
      },
      update: note !== undefined ? { note } : {},
    });

    return NextResponse.json({
      entry: {
        id: entry.id,
        externalPlayerId: entry.externalPlayerId,
        note: entry.note,
        createdAt: entry.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error("Save watchlist error:", error);
    return NextResponse.json(
      { error: "An error occurred while saving to watchlist", code: "INTERNAL_ERROR" },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "You must be logged in to update your watchlist", code: "UNAUTHORIZED" },
        { status: 401 },
      );
    }

    const { id: leagueId } = await params;
    const member = await resolveLeagueMember(leagueId, session.user.email);
    if ("error" in member) {
      return NextResponse.json(
        { error: member.error, code: member.code },
        { status: member.status },
      );
    }

    let externalPlayerId =
      request.nextUrl.searchParams.get("externalPlayerId")?.trim() ?? "";
    if (!externalPlayerId) {
      try {
        const body = (await request.json()) as { externalPlayerId?: unknown };
        if (typeof body.externalPlayerId === "string") {
          externalPlayerId = body.externalPlayerId.trim();
        }
      } catch {
        // Query param was absent and no JSON body was provided.
      }
    }

    if (!externalPlayerId) {
      return NextResponse.json(
        { error: "externalPlayerId is required", code: "VALIDATION_ERROR" },
        { status: 400 },
      );
    }

    await prisma.watchlistEntry.deleteMany({
      where: {
        userId: member.userId,
        leagueId,
        externalPlayerId,
      },
    });

    return NextResponse.json({ removed: externalPlayerId });
  } catch (error) {
    console.error("Remove watchlist error:", error);
    return NextResponse.json(
      { error: "An error occurred while removing from watchlist", code: "INTERNAL_ERROR" },
      { status: 500 },
    );
  }
}
