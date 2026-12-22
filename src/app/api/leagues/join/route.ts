import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { inviteErrors, resolveInvite } from "@/lib/invites";
import prisma from "@/lib/prisma";

function validateTeamName(teamName: string) {
  if (!teamName) return "Team name is required";
  if (teamName.length < 3 || teamName.length > 30) return "Team name must be between 3 and 30 characters";
  if (!/^[a-zA-Z0-9\s\-_']+$/.test(teamName)) return "Team name contains invalid characters";
}

function inviteFailure(code: keyof typeof inviteErrors, leagueId?: string) {
  const { error, status } = inviteErrors[code];
  return NextResponse.json({ error, code, leagueId }, { status });
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "You must be logged in to join a league", code: "UNAUTHORIZED" },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    const code = typeof body?.code === "string" ? body.code.trim().toUpperCase() : "";
    const teamName = typeof body?.teamName === "string" ? body.teamName.trim().replace(/\s+/g, " ") : "";
    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      select: { id: true },
    });
    if (!user) {
      return NextResponse.json({ error: "User not found", code: "USER_NOT_FOUND" }, { status: 404 });
    }

    const joinerEmail = session.user.email.toLowerCase();
    try {
      const result = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL lock_timeout = '2s'`;
        const [lockedLeague] = await tx.$queryRaw<{ id: string }[]>`
          SELECT league.id FROM "leagues" league
          JOIN "league_invites" invite ON invite."leagueId" = league.id
          WHERE invite.code = ${code}
          FOR NO KEY UPDATE OF league
        `;
        if (!lockedLeague) return { state: "INVITE_NOT_FOUND" } as const;

        // Read in a separate statement so a waiter sees the previous join's commit.
        const invite = await resolveInvite(tx, code, user.id);
        if (invite.state !== "READY") return invite;
        if (invite.league.id !== lockedLeague.id) return { state: "INVITE_NOT_FOUND" } as const;

        const validationError = validateTeamName(teamName);
        if (validationError) return { state: "VALIDATION_ERROR", validationError } as const;

        const leagueId = invite.league.id;
        const duplicateTeam = await tx.team.findFirst({ where: { leagueId, name: teamName }, select: { id: true } });
        if (duplicateTeam) return { state: "DUPLICATE_TEAM_NAME" } as const;

        await tx.leagueMembership.create({ data: { userId: user.id, leagueId, role: "MEMBER" } });
        const team = await tx.team.create({ data: { name: teamName, userId: user.id, leagueId } });
        await tx.leagueInvite.update({ where: { id: invite.inviteId }, data: { usedCount: { increment: 1 } } });
        await tx.leagueEmailInvite.updateMany({
          where: {
            leagueId,
            acceptedAt: null,
            OR: [{ inviteId: invite.inviteId }, { email: joinerEmail }],
          },
          data: { acceptedAt: new Date() },
        });
        return { state: "JOINED", league: invite.league, team } as const;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });

      switch (result.state) {
        case "JOINED":
          return NextResponse.json({ message: "Joined league successfully", league: result.league, team: result.team }, { status: 201 });
        case "VALIDATION_ERROR":
          return NextResponse.json({
            error: "Validation failed", code: result.state,
            details: [{ field: "teamName", message: result.validationError }],
          }, { status: 400 });
        case "DUPLICATE_TEAM_NAME":
          return NextResponse.json({ error: "A team with that name already exists in this league", code: result.state }, { status: 409 });
        case "ALREADY_MEMBER":
          return inviteFailure(result.state, result.league.id);
        default:
          return inviteFailure(result.state);
      }
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError)) throw error;
      if (error.code === "P2002") {
        const invite = await resolveInvite(prisma, code, user.id);
        return inviteFailure("ALREADY_MEMBER", invite.state === "ALREADY_MEMBER" ? invite.league.id : undefined);
      }
      if (error.code === "P2034" || (error.code === "P2010" && error.meta?.code === "55P03")) {
        return NextResponse.json({
          error: "The league is busy. Please try joining again.", code: "JOIN_CONFLICT",
        }, { status: 409 });
      }
      throw error;
    }
  } catch (error) {
    console.error("Join league error:", error);
    return NextResponse.json(
      { error: "An error occurred while joining the league", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
