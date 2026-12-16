-- CreateTable
CREATE TABLE "watchlist_entries" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "leagueId" TEXT NOT NULL,
    "externalPlayerId" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "watchlist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "watchlist_entries_userId_leagueId_idx" ON "watchlist_entries"("userId", "leagueId");

-- CreateIndex
CREATE UNIQUE INDEX "watchlist_entries_userId_leagueId_externalPlayerId_key" ON "watchlist_entries"("userId", "leagueId", "externalPlayerId");

-- AddForeignKey
ALTER TABLE "watchlist_entries" ADD CONSTRAINT "watchlist_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlist_entries" ADD CONSTRAINT "watchlist_entries_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "leagues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlist_entries" ADD CONSTRAINT "watchlist_entries_externalPlayerId_fkey" FOREIGN KEY ("externalPlayerId") REFERENCES "players"("externalPlayerId") ON DELETE CASCADE ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "transactions_leagueId_season_type_externalPlayerId_processedAt_" RENAME TO "transactions_leagueId_season_type_externalPlayerId_processe_idx";
