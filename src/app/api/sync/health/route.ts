import { NextResponse, type NextRequest } from "next/server";
import { requireCronAuth } from "@/lib/cron";
import { findActiveGames } from "@/lib/nfl/liveSync";
import { freshness, liveFeedStalled } from "@/lib/nfl/syncHealth";
import prisma from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const unauthorized = requireCronAuth(request);
  if (unauthorized) return unauthorized;

  const season = Number(request.nextUrl.searchParams.get("season"));
  const week = Number(request.nextUrl.searchParams.get("week"));
  if (!Number.isInteger(season) || season < 1 || !Number.isInteger(week) || week < 1) {
    return NextResponse.json({ error: "season and week query parameters are required" }, { status: 400 });
  }

  const now = new Date();
  const games = (await findActiveGames(now)).filter((game) => game.season === season && game.week === week);
  const deliveryKey = `delivery:${season}:${week}`;
  const scoresKey = `scores:${season}:${week}`;
  const chartingKey = `charting:${season}:${week}`;
  const rows = await prisma.syncHealth.findMany({
    where: { key: { in: ["players", "live", deliveryKey, scoresKey, chartingKey, ...games.map((game) => `feed:${game.externalGameId}`)] } },
  });
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const delivery = byKey.get(deliveryKey);
  const charting = byKey.get(chartingKey);
  const lastProcessed = byKey.get(scoresKey)?.succeededAt;
  const pendingDelivery = lastProcessed && (!delivery?.succeededAt || lastProcessed > delivery.succeededAt);

  return NextResponse.json({
    players: freshness(byKey.get("players"), 30 * 60 * 60_000, now),
    liveJob: freshness(byKey.get("live"), 3 * 60_000, now),
    feed: games.map((game) => {
      const row = byKey.get(`feed:${game.externalGameId}`);
      return {
        game: game.externalGameId,
        ...freshness(row, 3 * 60_000, now),
        stalled: liveFeedStalled(row?.changedAt, game.kickoff, now),
        lastChangeAt: row?.changedAt ?? null,
      };
    }),
    delivery: {
      status: !process.env.REALTIME_WEBHOOK_URL ? "local_only" :
        delivery?.failed ? "failed" :
          pendingDelivery && now.getTime() - lastProcessed.getTime() > 60_000 ? "lagging" :
            pendingDelivery || !delivery?.succeededAt ? "pending" : "delivered",
      lastProducedAt: lastProcessed ?? null,
      lastSuccessAt: delivery?.succeededAt ?? null,
    },
    reconciliation: {
      status: !charting ? "pending" : charting.failed ? "failed" : "succeeded",
      lastSuccessAt: charting?.succeededAt ?? null,
      lastAttemptAt: charting?.attemptedAt ?? null,
    },
  });
}
