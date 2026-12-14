import prisma from "@/lib/prisma";
import { authorizeLiveScores } from "@/lib/realtime/liveScoreAccess";
import type { ScoreSnapshot } from "@/lib/realtime/liveScoreState";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const access = await authorizeLiveScores(request);
  if (access instanceof Response) return access;

  const { leagueId, userId, season } = access;
  const matchupId = new URL(request.url).searchParams.get("matchupId");
  const asOf = new Date().toISOString();
  const matchups = await prisma.matchup.findMany({
    where: {
      leagueId,
      league: { memberships: { some: { userId } } },
      ...(matchupId ? { id: matchupId } : { season }),
    },
    select: {
      id: true,
      week: true,
      homeScore: true,
      awayScore: true,
      isComplete: true,
      scoreCorrectedAt: true,
      updatedAt: true,
    },
  });

  const snapshot: ScoreSnapshot = {
    asOf,
    scores: matchups.map((matchup) => ({
      matchupId: matchup.id,
      week: matchup.week,
      homeScore: matchup.homeScore === null ? null : Number(matchup.homeScore),
      awayScore: matchup.awayScore === null ? null : Number(matchup.awayScore),
      isComplete: matchup.isComplete,
      scoreCorrectedAt: matchup.scoreCorrectedAt?.toISOString() ?? null,
      updatedAt: matchup.updatedAt.toISOString(),
    })),
  };
  return Response.json(snapshot, { headers: { "Cache-Control": "private, no-store" } });
}
