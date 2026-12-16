import type { Prisma, PrismaClient, TradeStatus } from "@prisma/client";
import prisma from "@/lib/prisma";

export function effectiveTradeStatus(trade: { status: TradeStatus; expiresAt: Date }, now: Date): TradeStatus {
  return trade.status === "PENDING" && trade.expiresAt <= now ? "EXPIRED" : trade.status;
}

export function expirePendingTrades(
  now = new Date(),
  scope: { leagueId?: string; id?: string } = {},
  db: PrismaClient | Prisma.TransactionClient = prisma,
) {
  return db.trade.updateMany({
    where: { ...scope, status: "PENDING", expiresAt: { lte: now } },
    data: { status: "EXPIRED", respondedAt: now },
  });
}

export async function lockTrade(tx: Prisma.TransactionClient, leagueId: string, tradeId: string) {
  await tx.$queryRaw`SELECT "id" FROM "trades" WHERE "id" = ${tradeId} AND "leagueId" = ${leagueId} FOR UPDATE`;
}
