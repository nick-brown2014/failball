import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { performance } from "node:perf_hooks";
import { chromium, type Page } from "playwright";
import { startFeed } from "./feed";
import { commissioner, league, ownTeam, password, prisma, season, seed } from "./fixtures";
import { releaseGateEnv } from "./env";

const origin = "http://localhost:3145";
const feedOrigin = "http://127.0.0.1:3146";
const cronSecret = "local-f5-cron-secret";
const pages = [
  [`${league}/draft`, "Draft lobby"],
  [ownTeam, "Weekly Lineup"],
  [`${league}/waivers`, "Your Pending Claims"],
  [`${league}/standings`, "Standings"],
] as const;

async function server(): Promise<ChildProcess> {
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3145"], {
    env: {
      ...process.env, ...releaseGateEnv(), NEXTAUTH_URL: origin, NEXTAUTH_SECRET: "local-f5-nextauth-secret",
      CRON_SECRET: cronSecret, SLEEPER_BASE_URL: feedOrigin, PLAYER_IDS_URL: `${feedOrigin}/player-ids.csv`,
      NFL_PLAYER_PROVIDER: "sleeper", SLEEPER_PROJECTIONS_URL: `${feedOrigin}/projections`,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Next.js did not become ready")), 15_000);
      child.once("error", reject);
      child.once("exit", (code) => reject(new Error(`Next.js exited (${code})`)));
      child.stdout?.on("data", (chunk: Buffer) => {
        if (!chunk.toString().includes("Ready in")) return;
        clearTimeout(timeout);
        resolve();
      });
    });
    return child;
  } catch (error) {
    child.kill();
    throw error;
  }
}

async function measure(page: Page, route: string, heading: string) {
  const start = performance.now();
  await page.goto(route, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: heading, exact: true }).waitFor();
  return Math.round(performance.now() - start);
}

async function main() {
  await seed("score");
  const feed = await startFeed(season);
  const browser = await chromium.launch();
  try {
    for (const [route, heading] of pages) {
      const child = await server();
      const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 900 } });
      try {
        const sync = await fetch(`${origin}/api/sync/players`, { method: "POST", headers: { "x-cron-secret": cronSecret } });
        if (!sync.ok) throw new Error(await sync.text());
        const auth = await context.request.get("/api/auth/csrf");
        const login = await context.request.post("/api/auth/callback/credentials", {
          form: { csrfToken: (await auth.json()).csrfToken, email: commissioner, password, json: "true" },
        });
        if (!login.ok() || !(await context.storageState()).cookies.some((cookie) => cookie.name.endsWith("session-token"))) {
          throw new Error("Unable to authenticate baseline browser");
        }
        const page = await context.newPage();
        const upstream = feed.state.playerFetches;
        const cold = await measure(page, route, heading);
        const warm = [];
        for (let run = 0; run < 5; run++) warm.push(await measure(page, route, heading));
        warm.sort((a, b) => a - b);
        if (feed.state.playerFetches !== upstream) throw new Error(`Unexpected upstream fetch for ${route}`);
        console.log(`${route}: cold ${cold}ms; warm median ${warm[2]}ms [${warm.join(", ")}]; upstream player requests 0`);
      } finally {
        await context.close();
        const exit = once(child, "exit");
        child.kill();
        await exit;
      }
    }
  } finally {
    await browser.close();
    await feed.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
