CREATE TABLE "sync_health" (
    "key" TEXT NOT NULL,
    "attemptedAt" TIMESTAMP(3) NOT NULL,
    "succeededAt" TIMESTAMP(3),
    "changedAt" TIMESTAMP(3),
    "fingerprint" TEXT,
    "failed" BOOLEAN NOT NULL,
    CONSTRAINT "sync_health_pkey" PRIMARY KEY ("key")
);
