import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getAppUrl } from "@/lib/email/send";
import {
  getInviteSummary,
  LeagueFullError,
  MAX_INVITES_PER_REQUEST,
  parseInviteEmails,
  sendLeagueEmailInvites,
} from "@/lib/leagueEmailInvites";
import prisma from "@/lib/prisma";

async function getCommissioner(leagueId: string, email: string) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) return { user: null, membership: null };
  const membership = await prisma.leagueMembership.findUnique({
    where: { userId_leagueId: { userId: user.id, leagueId } },
    select: { role: true },
  });
  return { user, membership };
}

async function authorizeCommissioner(leagueId: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return {
      response: NextResponse.json(
        { error: "You must be logged in to manage email invites", code: "UNAUTHORIZED" },
        { status: 401 }
      ),
    };
  }

  const league = await prisma.league.findUnique({ where: { id: leagueId }, select: { id: true } });
  if (!league) {
    return {
      response: NextResponse.json(
        { error: "League not found", code: "NOT_FOUND" },
        { status: 404 }
      ),
    };
  }

  const { user, membership } = await getCommissioner(leagueId, session.user.email);
  if (!user || membership?.role !== "COMMISSIONER") {
    return {
      response: NextResponse.json(
        { error: "Only the commissioner can manage email invites", code: "FORBIDDEN" },
        { status: 403 }
      ),
    };
  }

  return { user };
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: leagueId } = await params;
    const auth = await authorizeCommissioner(leagueId);
    if ("response" in auth) return auth.response;

    const summary = await getInviteSummary(prisma, leagueId);
    if (!summary) {
      return NextResponse.json(
        { error: "League not found", code: "NOT_FOUND" },
        { status: 404 }
      );
    }
    return NextResponse.json(summary);
  } catch (error) {
    console.error("Get league email invites error:", error);
    return NextResponse.json(
      { error: "An error occurred while fetching email invites", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: leagueId } = await params;
    const auth = await authorizeCommissioner(leagueId);
    if ("response" in auth) return auth.response;

    const body = await request.json().catch(() => ({}));
    const parsed = parseInviteEmails(body.emails ?? "");

    const validationError = (message: string) =>
      NextResponse.json(
        { error: "Validation failed", code: "VALIDATION_ERROR", details: [{ field: "emails", message }] },
        { status: 400 }
      );

    if (parsed.invalid.length > 0) {
      return validationError(
        `Invalid email address${parsed.invalid.length > 1 ? "es" : ""}: ${parsed.invalid.join(", ")}`
      );
    }
    if (parsed.emails.length === 0) {
      return validationError("At least one valid email address is required");
    }
    if (parsed.emails.length > MAX_INVITES_PER_REQUEST) {
      return validationError(`You can send at most ${MAX_INVITES_PER_REQUEST} invites at a time`);
    }

    try {
      const { results } = await sendLeagueEmailInvites(prisma, {
        leagueId,
        commissionerId: auth.user.id,
        emails: parsed.emails,
        appUrl: getAppUrl(request),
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
    console.error("Send league email invites error:", error);
    return NextResponse.json(
      { error: "An error occurred while sending email invites", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
