import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  commissioner,
  league,
  ownTeam,
  password,
  prisma,
  season,
  seed,
} from "./fixtures";
import { startFeed } from "./feed";

async function login(page: Page, email = commissioner) {
  await page.goto("/auth/signin");
  await page.getByPlaceholder("Email address").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
}

async function sync(request: APIRequestContext, name: string, status = 200) {
  const response = await request.fetch(`/api/sync/${name}`, {
    method: name.startsWith("health") ? "GET" : "POST",
    headers: { "x-cron-secret": "local-f5-cron-secret" },
  });
  expect(response.status(), await response.text()).toBe(status);
  return response.json();
}

async function assertNoHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth + 1);
}

let feed: Awaited<ReturnType<typeof startFeed>>;

test.beforeEach(async ({ context, request }) => {
  await context.route(/^(?!http:\/\/localhost:3145\/)/, (route) => route.abort());
  feed = await startFeed(season);
  await sync(request, "players");
});

test.afterEach(async () => {
  await feed?.close();
});

test.afterAll(async () => prisma.$disconnect());

test("F6 persisted watchlist works across free agents, waivers, and draft views", async ({
  page,
}) => {
  await seed("score");
  await prisma.player.upsert({
    where: { externalPlayerId: "f6-fa-1" },
    update: {
      fullName: "Watchlist Target One",
      position: "WR",
      nflTeam: "KC",
      injuryStatus: "Questionable",
      active: true,
    },
    create: {
      externalPlayerId: "f6-fa-1",
      fullName: "Watchlist Target One",
      position: "WR",
      nflTeam: "KC",
      injuryStatus: "Questionable",
      active: true,
    },
  });
  await prisma.player.upsert({
    where: { externalPlayerId: "f6-fa-2" },
    update: {
      fullName: "Other Free Agent Two",
      position: "RB",
      nflTeam: "MIA",
      injuryStatus: null,
      active: true,
    },
    create: {
      externalPlayerId: "f6-fa-2",
      fullName: "Other Free Agent Two",
      position: "RB",
      nflTeam: "MIA",
      injuryStatus: null,
      active: true,
    },
  });
  await prisma.game.create({
    data: {
      externalGameId: "f6-game-kc-buf",
      season,
      week: 1,
      homeTeam: "KC",
      awayTeam: "BUF",
      kickoff: new Date(Date.now() + 24 * 60 * 60 * 1000),
      status: "SCHEDULED",
    },
  });
  await prisma.playerProjection.upsert({
    where: {
      source_season_week_externalPlayerId: {
        source: "rotowire",
        season,
        week: 1,
        externalPlayerId: "f6-fa-1",
      },
    },
    update: {
      position: "WR",
      stats: { rec: 5, targets: 9, rec_yd: 55, fum_lost: 1 },
      fetchedAt: new Date(),
    },
    create: {
      source: "rotowire",
      season,
      week: 1,
      externalPlayerId: "f6-fa-1",
      position: "WR",
      stats: { rec: 5, targets: 9, rec_yd: 55, fum_lost: 1 },
      fetchedAt: new Date(),
    },
  });

  await login(page);

  // Free Agents: save player, verify weekly cues + projection + persistence across reload
  await page.goto(`${league}/free-agents`);
  await page.getByPlaceholder("Search by name").fill("Watchlist Target One");
  const watchBtn = page.getByRole("button", {
    name: "Save Watchlist Target One to watchlist",
  });
  await expect(watchBtn).toBeVisible();
  await expect(page.getByText("Questionable")).toBeVisible();
  await expect(page.getByText(/vs BUF/)).toBeVisible();
  await watchBtn.click();
  await expect(
    page.getByRole("button", {
      name: "Remove Watchlist Target One from watchlist",
    }),
  ).toBeVisible();

  await page.reload();
  await expect(
    page.getByRole("button", { name: "Compare Watchlist (1)" }),
  ).toBeVisible();

  // Filter by Watchlist only
  await page.getByRole("button", { name: /Watchlist$/ }).click();
  await expect(page.getByText("Watchlist Target One")).toBeVisible();
  await expect(page.getByText("Other Free Agent Two")).toHaveCount(0);

  // Open Compare Watchlist drawer
  await page.getByRole("button", { name: "Compare Watchlist (1)" }).click();
  const dialog = page.getByRole("dialog", { name: /Compare Watchlist/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Watchlist Target One")).toBeVisible();
  await expect(dialog.getByText("Questionable")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await assertNoHorizontalOverflow(page);

  // Waivers carries the saved watchlist count & filter
  await page.goto(`${league}/waivers`);
  await expect(
    page.getByRole("button", { name: "Compare Watchlist (1)" }),
  ).toBeVisible();
  await assertNoHorizontalOverflow(page);

  // Draft room carries the saved watchlist count & Solo Mock Draft entry
  await page.goto(`${league}/draft`);
  await expect(
    page.getByRole("button", { name: "Compare Watchlist (1)" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Solo Mock Draft" }),
  ).toBeVisible();
  await assertNoHorizontalOverflow(page);
});

test("F6 translated Failball projections and weekly cues render consistently in My Team and Matchup", async ({
  page,
}) => {
  await seed("score");
  await prisma.game.create({
    data: {
      externalGameId: "f6-game-w1-kc",
      season,
      week: 1,
      homeTeam: "KC",
      awayTeam: "DAL",
      kickoff: new Date(Date.now() + 24 * 60 * 60 * 1000),
      status: "SCHEDULED",
    },
  });
  await prisma.playerProjection.upsert({
    where: {
      source_season_week_externalPlayerId: {
        source: "rotowire",
        season,
        week: 1,
        externalPlayerId: "101",
      },
    },
    update: {
      position: "QB",
      stats: {
        pass_att: 35,
        pass_cmp: 20,
        pass_int: 2,
        pass_sack: 3,
        fum_lost: 1,
      },
      fetchedAt: new Date(),
    },
    create: {
      source: "rotowire",
      season,
      week: 1,
      externalPlayerId: "101",
      position: "QB",
      stats: {
        pass_att: 35,
        pass_cmp: 20,
        pass_int: 2,
        pass_sack: 3,
        fum_lost: 1,
      },
      fetchedAt: new Date(),
    },
  });

  await login(page);

  // My Team shows projected starter total, Failball projection + freshness + breakdown, kickoff, and status pill
  await page.goto(ownTeam);
  await expect(page.getByText(/Projected starters:/)).toBeVisible();
  const lineupSection = page.locator("section", { hasText: "Weekly Lineup" });
  await expect(lineupSection.getByText("Healthy")).toBeVisible();
  await expect(lineupSection.getByText(/vs DAL/)).toBeVisible();
  await expect(lineupSection.getByText("Fresh")).toBeVisible();
  await lineupSection.getByRole("button", { name: "Breakdown" }).first().click();
  await expect(lineupSection.getByText(/Interception|Incomplete|Sack/i).first()).toBeVisible();
  await assertNoHorizontalOverflow(page);

  // Matchup page shows projected totals, kickoff for playing team, and BYE for team without a game
  await page.goto(`${league}/matchups/f5-matchup`);
  await expect(page.getByText(/· Proj /).first()).toBeVisible();
  await expect(page.getByText(/vs DAL/)).toBeVisible();
  await expect(page.getByText("BYE", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Fresh").first()).toBeVisible();
  await assertNoHorizontalOverflow(page);
});

test("F6 isolated solo mock draft completes with recap and makes zero writes to real league tables", async ({
  page,
}) => {
  await seed("score");
  await prisma.user.update({ where: { id: "f5-owner" }, data: { inboxEnabled: true } });
  const mockPlayers = [
    { id: "f6-mock-1", name: "Mock QB One", pos: "QB" as const, team: "KC" },
    { id: "f6-mock-2", name: "Mock QB Two", pos: "QB" as const, team: "BUF" },
    { id: "f6-mock-3", name: "Mock RB One", pos: "RB" as const, team: "DAL" },
    { id: "f6-mock-4", name: "Mock RB Two", pos: "RB" as const, team: "MIA" },
    { id: "f6-mock-5", name: "Mock RB Three", pos: "RB" as const, team: "NYJ" },
    { id: "f6-mock-6", name: "Mock WR One", pos: "WR" as const, team: "PHI" },
    { id: "f6-mock-7", name: "Mock WR Two", pos: "WR" as const, team: "SF" },
    { id: "f6-mock-8", name: "Mock WR Three", pos: "WR" as const, team: "DET" },
    { id: "f6-mock-9", name: "Mock TE One", pos: "TE" as const, team: "CIN" },
    { id: "f6-mock-10", name: "Mock TE Two", pos: "TE" as const, team: "BAL" },
  ];
  for (const player of mockPlayers) {
    await prisma.player.upsert({
      where: { externalPlayerId: player.id },
      update: { fullName: player.name, position: player.pos, nflTeam: player.team, active: true },
      create: {
        externalPlayerId: player.id,
        fullName: player.name,
        position: player.pos,
        nflTeam: player.team,
        active: true,
      },
    });
  }

  const before = {
    drafts: await prisma.draft.count({ where: { leagueId: "f5-league" } }),
    picks: await prisma.draftPick.count({
      where: { draft: { leagueId: "f5-league" } },
    }),
    rosters: await prisma.rosterSlot.count({
      where: { team: { leagueId: "f5-league" } },
    }),
    txns: await prisma.transaction.count({ where: { leagueId: "f5-league" } }),
  };

  await login(page);
  await page.goto(`${league}/draft/mock`);
  await expect(
    page.getByRole("heading", { name: "Solo Mock Draft" }),
  ).toBeVisible();
  await expect(page.getByText(/Zero league writes/i)).toBeVisible();

  await page.getByLabel("Teams").selectOption("4");
  await page.getByLabel("Rounds").selectOption("3");
  await page.getByLabel("Your draft slot").selectOption("2");
  await page.getByRole("button", { name: "Start Mock Draft" }).click();

  // Bot picked #1, user is on the clock at #2
  await expect(page.getByText("On the clock: Alpha Home Team")).toBeVisible();
  await expect(page.locator("header").getByText("Preseason", { exact: true })).toBeVisible();
  const inbox = await page.request.get("/api/inbox");
  await expect(inbox).toBeOK();
  const { enabled, alerts } = await inbox.json();
  expect(enabled).toBe(true);
  expect(alerts.filter((alert: { key: string }) => /^draft(?:-pick)?:/.test(alert.key))).toEqual([]);
  await assertNoHorizontalOverflow(page);

  // Draft first available player
  await page.getByRole("button", { name: "Draft" }).first().click();

  // Finish the remaining picks and verify recap
  await page.getByRole("button", { name: "Sim remaining picks" }).click();
  await expect(
    page.getByRole("heading", { name: "Mock Draft Recap" }),
  ).toBeVisible();
  await expect(page.getByText("Projected Team Standings")).toBeVisible();
  await expect(page.getByText("Full Mock Draft Board")).toBeVisible();
  await assertNoHorizontalOverflow(page);

  const after = {
    drafts: await prisma.draft.count({ where: { leagueId: "f5-league" } }),
    picks: await prisma.draftPick.count({
      where: { draft: { leagueId: "f5-league" } },
    }),
    rosters: await prisma.rosterSlot.count({
      where: { team: { leagueId: "f5-league" } },
    }),
    txns: await prisma.transaction.count({ where: { leagueId: "f5-league" } }),
  };
  expect(after).toEqual(before);
  await page.goto(`${league}/draft`);
  await expect(page.getByRole("heading", { name: "Draft Room" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Correct the latest pick" })).toHaveCount(0);

  // Clean up mock players so other specs see only the base feed players
  await prisma.player.deleteMany({
    where: { externalPlayerId: { startsWith: "f6-" } },
  });
});
