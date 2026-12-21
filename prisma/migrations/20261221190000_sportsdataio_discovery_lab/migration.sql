CREATE TABLE "discovery_lab_feeds" (
    "feed" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "discovery_lab_feeds_pkey" PRIMARY KEY ("feed", "scope")
);
