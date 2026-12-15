ALTER TABLE "waiver_claims" ADD COLUMN "failureReason" TEXT;

CREATE INDEX "transactions_leagueId_season_type_externalPlayerId_processedAt_idx"
ON "transactions"("leagueId", "season", "type", "externalPlayerId", "processedAt");
