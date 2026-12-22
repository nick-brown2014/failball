-- CreateTable
CREATE TABLE "league_email_invites" (
    "id" TEXT NOT NULL,
    "leagueId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "inviteId" TEXT NOT NULL,
    "invitedById" TEXT NOT NULL,
    "sendCount" INTEGER NOT NULL DEFAULT 0,
    "lastSentAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "league_email_invites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "league_email_invites_inviteId_key" ON "league_email_invites"("inviteId");

-- CreateIndex
CREATE INDEX "league_email_invites_leagueId_acceptedAt_idx" ON "league_email_invites"("leagueId", "acceptedAt");

-- CreateIndex
CREATE UNIQUE INDEX "league_email_invites_leagueId_email_key" ON "league_email_invites"("leagueId", "email");

-- AddForeignKey
ALTER TABLE "league_email_invites" ADD CONSTRAINT "league_email_invites_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "leagues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "league_email_invites" ADD CONSTRAINT "league_email_invites_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "league_invites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "league_email_invites" ADD CONSTRAINT "league_email_invites_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
