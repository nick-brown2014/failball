import { defineConfig } from "@playwright/test";
import { releaseGateEnv } from "./tests/browser/env";

const baseURL = "http://localhost:3145";
const feed = "http://127.0.0.1:3146";

export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  forbidOnly: !!process.env.CI,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "390px", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: process.env.F5_PRODUCTION === "1" ? "npm run start -- -p 3145" : "npm run dev -- -p 3145",
    url: baseURL,
    timeout: 120_000,
    env: {
      ...releaseGateEnv(),
      NEXTAUTH_URL: baseURL,
      NEXTAUTH_SECRET: "local-f5-nextauth-secret",
      CRON_SECRET: "local-f5-cron-secret",
      NFL_PLAYER_PROVIDER: "sleeper",
      SLEEPER_BASE_URL: feed,
      SLEEPER_PROJECTIONS_URL: `${feed}/projections`,
      PLAYER_IDS_URL: `${feed}/player-ids.csv`,
      NFL_PBP_PROVIDER: "sportsdataio",
      SPORTSDATAIO_BASE_URL: feed,
      SPORTSDATAIO_API_KEY: "local",
      NFL_CHARTING_PROVIDER: "charting",
      CHARTING_BASE_URL: feed,
      CHARTING_API_KEY: "local",
      REALTIME_WEBHOOK_URL: `${feed}/delivery`,
      RESEND_API_KEY: "",
    },
  },
});
