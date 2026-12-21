import prisma from "../src/lib/prisma";
import { parseDiscoveryScope } from "../src/lib/nfl/providers/discoveryLab";
import { syncDiscoveryLab } from "../src/lib/nfl/syncDiscoveryLab";

async function main() {
  const [type, first, second] = process.argv.slice(2);
  const scope = parseDiscoveryScope(type, type === "date" ? null : first, second, type === "date" ? first : null);
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be explicitly exported");
  if (!process.env.SDIO_API_KEY?.trim()) throw new Error("SDIO_API_KEY is not set");
  const result = await syncDiscoveryLab(scope);
  console.log(JSON.stringify(result, null, 2));
  if (Object.keys(result.errors).length) process.exitCode = 1;
}

void main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Discovery Lab sync failed");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
