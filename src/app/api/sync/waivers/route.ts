/**
 * Scheduled waiver processing.
 *
 * `POST /api/sync/waivers` (cron secret) resolves eligible waiver claims. Leagues
 * with pending claims are retried on later days if their normal run was missed.
 * Pass `?leagueId=` to process one league, or `?force=1` to run all leagues.
 *
 * Vercel Cron issues GET, so both verbs are handled.
 */

import { NextResponse, type NextRequest } from "next/server";
import { requireCronAuth } from "@/lib/cron";
import { getAppUrl } from "@/lib/email/send";
import prisma from "@/lib/prisma";
import { currentWeek } from "@/lib/schedule/currentWeek";
import { processWaivers, type WaiverProcessSummary } from "@/lib/waivers/process";
import { WAIVER_CLEAR_HOUR } from "@/lib/waivers/policy";
import { WaiverStatus } from "@prisma/client";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function handle(request: NextRequest) {
  const unauthorized = requireCronAuth(request);
  if (unauthorized) return unauthorized;

  const searchParams = request.nextUrl.searchParams;
  const leagueId = searchParams.get("leagueId");
  const force = ["1", "true"].includes(
    (searchParams.get("force") ?? "").toLowerCase(),
  );
  const now = new Date();
  const today = now.getUTCDay();

  try {
    const leagues = await prisma.league.findMany({
      where: {
        isActive: true,
        ...(leagueId ? { id: leagueId } : {}),
      },
      select: {
        id: true,
        season: true,
        settings: { select: { waiverProcessDay: true } },
        waiverClaims: { where: { status: WaiverStatus.PENDING }, select: { id: true }, take: 1 },
      },
    });

    const summaries: WaiverProcessSummary[] = [];
    const skipped: Array<{ leagueId: string; reason: string }> = [];

    for (const league of leagues) {
      const processDay = league.settings?.waiverProcessDay;
      const scheduled = processDay === today && now.getUTCHours() >= WAIVER_CLEAR_HOUR;
      if (!force && !leagueId && !scheduled && league.waiverClaims.length === 0) {
        skipped.push({ leagueId: league.id, reason: "Not this league's waiver day" });
        continue;
      }

      const week = await currentWeek(prisma, league.id, league.season);
      summaries.push(
        await processWaivers(prisma, {
          leagueId: league.id,
          week,
          season: league.season,
          resetWeeklyPriority: scheduled || force || !!leagueId,
          appUrl: getAppUrl(request),
        }),
      );
    }

    return NextResponse.json({
      ok: true,
      day: today,
      leaguesProcessed: summaries.length,
      claimsProcessed: summaries.reduce((total, s) => total + s.processed, 0),
      claimsApproved: summaries.reduce((total, s) => total + s.approved, 0),
      skipped,
      summaries,
    });
  } catch (error) {
    console.error("sync/waivers failed", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 },
    );
  }
}

export const GET = handle;
export const POST = handle;
