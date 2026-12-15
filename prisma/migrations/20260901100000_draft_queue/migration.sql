CREATE TABLE "draft_queue_entries" (
    "draftId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "externalPlayerId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    CONSTRAINT "draft_queue_entries_pkey" PRIMARY KEY ("draftId", "teamId", "externalPlayerId")
);

CREATE INDEX "drafts_status_pickDeadline_idx" ON "drafts"("status", "pickDeadline");
CREATE UNIQUE INDEX "draft_queue_entries_draftId_teamId_position_key" ON "draft_queue_entries"("draftId", "teamId", "position");
CREATE INDEX "draft_queue_entries_draftId_externalPlayerId_idx" ON "draft_queue_entries"("draftId", "externalPlayerId");

ALTER TABLE "draft_queue_entries" ADD CONSTRAINT "draft_queue_entries_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "draft_queue_entries" ADD CONSTRAINT "draft_queue_entries_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "draft_queue_entries" ADD CONSTRAINT "draft_queue_entries_externalPlayerId_fkey" FOREIGN KEY ("externalPlayerId") REFERENCES "players"("externalPlayerId") ON DELETE CASCADE ON UPDATE CASCADE;
