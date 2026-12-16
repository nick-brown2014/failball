import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { commissionerError, getCommissioner } from "@/lib/commissioner/guard";
import { publishDraftPick, publishDraftState } from "@/lib/draft/events";
import {
  DraftServiceError,
  makeDraftPick,
  settleExpiredDraftPicks,
  undoDraftPick,
} from "@/lib/draft/service";
import { getDraftMember } from "@/lib/draft/state";
import prisma from "@/lib/prisma";

function responseForError(error: unknown) {
  if (error instanceof DraftServiceError) {
    const status = DRAFT_ERROR_STATUS[error.code] ?? 400;
    return NextResponse.json({ error: error.message, code: error.code }, { status });
  }
  return NextResponse.json(
    { error: "Unable to make pick", code: "INTERNAL_ERROR" },
    { status: 500 },
  );
}

const DRAFT_ERROR_STATUS: Record<string, number> = {
  DRAFT_NOT_IN_PROGRESS: 400,
  INVALID_DRAFT_ORDER: 400,
  PLAYER_NOT_DRAFTABLE: 400,
  PLAYER_ALREADY_DRAFTED: 409,
  ROSTER_FULL: 400,
  STALE_PICK: 409,
  NOT_ON_CLOCK: 403,
};

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const auth = await getCommissioner(id);
    if ("response" in auth) return auth.response;
    const { draftId, expectedPickId, reason } = (await request.json().catch(() => null)) ?? {};
    if (typeof draftId !== "string" || !draftId || typeof expectedPickId !== "string" || !expectedPickId ||
        typeof reason !== "string" || !reason.trim() || reason.trim().length > 500) {
      return commissionerError("Draft, latest pick, and a reason (up to 500 characters) are required", "VALIDATION_ERROR", 400);
    }
    const draft = await undoDraftPick({ leagueId: id, draftId, expectedPickId, reason: reason.trim(), actorId: auth.user.id });
    publishDraftState({ ...draft, draftId: draft.id });
    return NextResponse.json({ draft });
  } catch (error) {
    if (error instanceof DraftServiceError) {
      return commissionerError(error.message, error.code, error.code === "FORBIDDEN" ? 403 : 409);
    }
    console.error("Undo draft pick error:", error);
    return commissionerError("Unable to undo draft pick", "INTERNAL_ERROR", 500);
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
        { error: "You must be logged in to make a pick", code: "UNAUTHORIZED" },
        { status: 401 },
      );
    }
    const { id } = await params;
    const member = await getDraftMember(id, session.user.email);
    if (!member?.team) {
      return NextResponse.json(
        { error: "You are not a member of this league", code: "FORBIDDEN" },
        { status: 403 },
      );
    }

    const body = await request.json().catch(() => ({}));
    if (typeof body.externalPlayerId !== "string" || !body.externalPlayerId ||
        !Number.isSafeInteger(body.expectedPick) || body.expectedPick < 1) {
      return NextResponse.json(
        { error: "externalPlayerId and expectedPick are required", code: "VALIDATION_ERROR" },
        { status: 400 },
      );
    }
    const draft = await prisma.draft.findFirst({ where: { leagueId: id }, select: { id: true } });
    if (!draft) {
      return NextResponse.json({ error: "Draft not found", code: "NOT_FOUND" }, { status: 404 });
    }
    const expired = await settleExpiredDraftPicks(draft.id);
    expired.forEach(publishDraftPick);

    const result = await makeDraftPick({
      draftId: draft.id,
      externalPlayerId: body.externalPlayerId,
      expectedPick: body.expectedPick,
      teamId: member.team.id,
    });
    publishDraftPick(result);
    return NextResponse.json({ pick: result.pick, draft: result });
  } catch (error) {
    if (!(error instanceof DraftServiceError)) console.error("Make draft pick error:", error);
    return responseForError(error);
  }
}
