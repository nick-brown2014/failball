import { Position } from "@prisma/client";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getLastSeasonSummaries } from "@/lib/draft/history";
import { rankMockDraftPool, type MockDraftPlayer } from "@/lib/draft/mock";
import { getLastSeason } from "@/lib/draft/season";
import { DRAFT_POSITION_ORDER } from "@/lib/draft/service";
import { getDraftMember } from "@/lib/draft/state";
import prisma from "@/lib/prisma";
import { getProjectedScores } from "@/lib/projections/service";
import { getWeeklyPlayerContexts } from "@/lib/projections/weekly";
import { currentWeek } from "@/lib/schedule/currentWeek";

/**
 * Read-only endpoint that prepares the player pool and league settings for an
 * isolated solo mock draft. Never writes to any league or draft table.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "You must be logged in to run a mock draft", code: "UNAUTHORIZED" },
        { status: 401 },
      );
    }

    const { id: leagueId } = await params;
    const member = await getDraftMember(leagueId, session.user.email);
    if (!member) {
      return NextResponse.json(
        { error: "You are not a member of this league", code: "FORBIDDEN" },
        { status: 403 },
      );
    }

    const league = await prisma.league.findUnique({
      where: { id: leagueId },
      select: {
        id: true,
        name: true,
        season: true,
        maxTeams: true,
        settings: true,
      },
    });
    if (!league) {
      return NextResponse.json(
        { error: "League not found", code: "NOT_FOUND" },
        { status: 404 },
      );
    }

    const rawPlayers = await prisma.player.findMany({
      where: {
        active: true,
        position: { in: DRAFT_POSITION_ORDER },
      },
      select: {
        externalPlayerId: true,
        fullName: true,
        position: true,
        nflTeam: true,
        injuryStatus: true,
      },
    });

    const season = league.season;
    const lastSeason = getLastSeason(season);
    const week = await currentWeek(prisma, leagueId, season);
    const settingsRecord = league.settings as unknown as Record<string, unknown> | null;

    const [projectedScores, lastSeasonSummaries] = await Promise.all([
      league.settings
        ? getProjectedScores({
            leagueId,
            season,
            leagueSettings: settingsRecord ?? undefined,
          })
        : Promise.resolve([]),
      league.settings
        ? getLastSeasonSummaries(
            rawPlayers.map((player) => player.externalPlayerId),
            lastSeason,
            settingsRecord ?? {},
            false,
          )
        : Promise.resolve(new Map()),
    ]);

    const projectedById = new Map(
      projectedScores.map((score) => [score.externalPlayerId, score]),
    );

    const draftPool: MockDraftPlayer[] = rawPlayers
      .filter((player): player is typeof player & { position: Position } => player.position !== null)
      .map((player) => {
        const projected = projectedById.get(player.externalPlayerId);
        const prior = lastSeasonSummaries.get(player.externalPlayerId);
        return {
          externalPlayerId: player.externalPlayerId,
          fullName: player.fullName,
          position: player.position,
          nflTeam: player.nflTeam,
          injuryStatus: player.injuryStatus,
          rank: 0,
          projectedTotalPoints: projected?.totalPoints ?? null,
          projectedAvgPoints: projected?.avgPoints ?? null,
          lastSeasonTotalPoints: prior?.totalPoints ?? null,
        };
      });

    // Cap pool to top 260 ranked players so client-side mock drafts stay snappy while covering 16x15 drafts.
    const ranked = rankMockDraftPool(draftPool).slice(0, 260);
    const weeklyContexts = await getWeeklyPlayerContexts({
      leagueId,
      season,
      week,
      externalPlayerIds: ranked.map((player) => player.externalPlayerId),
      playerMap: new Map(
        ranked.map((player) => [
          player.externalPlayerId,
          {
            nflTeam: player.nflTeam,
            injuryStatus: player.injuryStatus,
            position: player.position,
          },
        ]),
      ),
      leagueSettings: settingsRecord,
    });

    const players = ranked.map((player) => {
      const weekly = weeklyContexts.get(player.externalPlayerId);
      return {
        ...player,
        cue: weekly?.cue ?? null,
        projection: weekly?.projection ?? null,
      };
    });

    return NextResponse.json({
      league: {
        id: league.id,
        name: league.name,
        season: league.season,
        maxTeams: league.maxTeams,
      },
      week,
      userTeamName: member.team?.name ?? "Your Team",
      settings: league.settings
        ? {
            rosterSize: league.settings.rosterSize,
            qbSlots: league.settings.qbSlots,
            rbSlots: league.settings.rbSlots,
            wrSlots: league.settings.wrSlots,
            teSlots: league.settings.teSlots,
            stSlots: league.settings.stSlots,
            defSlots: league.settings.defSlots,
            flexSlots: league.settings.flexSlots,
          }
        : {
            rosterSize: 15,
            qbSlots: 1,
            rbSlots: 2,
            wrSlots: 2,
            teSlots: 1,
            stSlots: 1,
            defSlots: 1,
            flexSlots: 1,
          },
      players,
    });
  } catch (error) {
    console.error("Get mock draft pool error:", error);
    return NextResponse.json(
      { error: "An error occurred while loading mock draft pool", code: "INTERNAL_ERROR" },
      { status: 500 },
    );
  }
}
