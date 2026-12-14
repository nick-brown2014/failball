import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";

export async function isLeagueMember(userId: string, leagueId: string) {
  return Boolean(await prisma.leagueMembership.findUnique({
    where: { userId_leagueId: { userId, leagueId } },
    select: { id: true },
  }));
}

export async function authorizeLiveScores(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) return new Response("Unauthorized", { status: 401 });

  const leagueId = new URL(request.url).searchParams.get("leagueId");
  if (!leagueId) return new Response("leagueId is required", { status: 400 });
  const membership = await prisma.leagueMembership.findUnique({
    where: { userId_leagueId: { userId, leagueId } },
    select: { league: { select: { season: true } } },
  });
  if (!membership) {
    return new Response("Forbidden", { status: 403 });
  }

  return { userId, leagueId, season: membership.league.season };
}
