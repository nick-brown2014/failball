import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getAppUrl } from "@/lib/email/send";
import {
  getInviteSummary,
  LeagueFullError,
  remindPendingInvites,
} from "@/lib/leagueEmailInvites";
import prisma from "@/lib/prisma";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "You must be logged in to send reminders", code: "UNAUTHORIZED" },
        { status: 401 }
      );
    }

    const { id: leagueId } = await params;
    const league = await prisma.league.findUnique({ where: { id: leagueId }, select: { id: true } });
    if (!league) {
      return NextResponse.json(
        { error: "League not found", code: "NOT_FOUND" },
        { status: 404 }
      );
    }

    const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
    const membership = user
      ? await prisma.leagueMembership.findUnique({
          where: { userId_leagueId: { userId: user.id, leagueId } },
          select: { role: true },
        })
      : null;
    if (!user || membership?.role !== "COMMISSIONER") {
      return NextResponse.json(
        { error: "Only the commissioner can send reminders", code: "FORBIDDEN" },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const inviteIds = Array.isArray(body.inviteIds)
      ? body.inviteIds.filter((value: unknown): value is string => typeof value === "string")
      : undefined;

    try {
      const { results } = await remindPendingInvites(prisma, {
        leagueId,
        appUrl: getAppUrl(request),
        inviteIds,
      });
      const summary = await getInviteSummary(prisma, leagueId);
      return NextResponse.json({ results, summary });
    } catch (error) {
      if (error instanceof LeagueFullError) {
        return NextResponse.json(
          { error: "This league is full", code: "LEAGUE_FULL" },
          { status: 409 }
        );
      }
      throw error;
    }
  } catch (error) {
    console.error("Send league invite reminders error:", error);
    return NextResponse.json(
      { error: "An error occurred while sending reminders", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
