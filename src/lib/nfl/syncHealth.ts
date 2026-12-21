import { createHash } from "node:crypto";
import prisma from "@/lib/prisma";

export async function recordSyncHealth(key: string, success: boolean, progress?: unknown, client = prisma) {
  const now = new Date();
  const fingerprint = progress === undefined ? undefined :
    createHash("sha256").update(JSON.stringify(progress)).digest("hex");
  const previous = fingerprint ? await client.syncHealth.findUnique({ where: { key } }) : null;
  const data = {
    attemptedAt: now,
    succeededAt: success ? now : undefined,
    changedAt: fingerprint && fingerprint !== previous?.fingerprint ? now : undefined,
    fingerprint,
    failed: !success,
  };
  await client.syncHealth.upsert({ where: { key }, create: { key, ...data }, update: data });
}

export function freshness(
  row: { succeededAt: Date | null; failed: boolean } | undefined,
  maxAge: number,
  now: Date,
) {
  return {
    freshness: !row?.succeededAt ? "missing" :
      now.getTime() - row.succeededAt.getTime() > maxAge ? "stale" : "fresh",
    lastSuccessAt: row?.succeededAt ?? null,
    lastAttempt: !row ? "never" : row.failed ? "failed" : "succeeded",
  };
}

export function liveFeedStalled(
  changedAt: Date | null | undefined,
  kickoff: Date,
  now: Date,
) {
  return now.getTime() - (changedAt ?? kickoff).getTime() > 5 * 60_000;
}
