ALTER TABLE "draft_picks" ADD COLUMN "removedQueue" JSONB;
ALTER TYPE "TradeStatus" ADD VALUE 'WITHDRAWN';
CREATE INDEX "trades_status_expiresAt_idx" ON "trades"("status", "expiresAt");

ALTER TABLE "users" ADD COLUMN "inboxEnabled" BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE "inbox_dismissals" (
    "userId" TEXT NOT NULL,
    "alertKey" TEXT NOT NULL,
    "dismissedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inbox_dismissals_pkey" PRIMARY KEY ("userId", "alertKey"),
    CONSTRAINT "inbox_dismissals_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
