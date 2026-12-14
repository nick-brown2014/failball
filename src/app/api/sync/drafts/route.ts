import { NextResponse, type NextRequest } from "next/server";
import { requireCronAuth } from "@/lib/cron";
import { publishDraftPick } from "@/lib/draft/events";
import { settleExpiredDraftPicks } from "@/lib/draft/service";
import prisma from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: NextRequest) {
  const unauthorized = requireCronAuth(request);
  if (unauthorized) return unauthorized;

  const drafts = await prisma.draft.findMany({
    where: { status: "IN_PROGRESS", pickDeadline: { lte: new Date() } },
    select: { id: true },
    orderBy: { pickDeadline: "asc" },
  });
  let picks = 0;
  let failed = 0;
  for (const draft of drafts) {
    try {
      const settled = await settleExpiredDraftPicks(draft.id);
      settled.forEach(publishDraftPick);
      picks += settled.length;
    } catch (error) {
      console.error("sync/drafts failed", { draftId: draft.id, error });
      failed += 1;
    }
  }
  return NextResponse.json(
    { drafts: drafts.length, picks, failed },
    { status: failed ? 500 : 200 },
  );
}
