import { expect, test } from "@playwright/test";
import { commissioner, league, ownTeam, password, prisma, season, seed } from "./fixtures";

test.afterAll(async () => prisma.$disconnect());

test.beforeEach(async ({ page, context }) => {
  await seed("score");
  await prisma.user.update({ where: { id: "f5-owner" }, data: { inboxEnabled: true } });
  await context.route(/^(?!http:\/\/localhost:3145\/)/, (route) => route.abort());
  await page.goto("/auth/signin");
  await page.getByPlaceholder("Email address").fill(commissioner);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
});

test("inbox keeps read alerts actionable, persists receipts, filters unread, and dismisses", async ({ page }) => {
  const trade = await prisma.trade.create({ data: {
    leagueId: "f5-league", proposingTeamId: "f5-away", receivingTeamId: "f5-home",
    proposedById: "f5-manager", expiresAt: new Date(Date.now() + 3_600_000),
  } });
  await page.goto("/inbox");
  const title = page.getByRole("link", { name: /Trade offer awaiting/ });
  const card = page.getByRole("listitem").filter({ has: title });
  await expect(card).toHaveAttribute("data-read", "false");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
  await page.getByRole("button", { name: /Mark as read: Trade offer/ }).click();
  await expect(card).toHaveAttribute("data-read", "true");
  await page.reload();
  await expect(card).toHaveAttribute("data-read", "true");
  expect(await prisma.inboxRead.count({ where: { userId: "f5-owner", alertKey: `trade:${trade.id}` } })).toBe(1);
  expect(await prisma.inboxRead.count({ where: { userId: "f5-manager", alertKey: `trade:${trade.id}` } })).toBe(0);
  await page.getByRole("button", { name: /^Unread \(/ }).click();
  await expect(title).toHaveCount(0);
  await page.getByRole("button", { name: "All alerts", exact: true }).click();
  await title.click();
  await expect(page).toHaveURL(`${league}/trades#${trade.id}`);
  await page.goto("/inbox");
  await page.getByRole("button", { name: /Dismiss: Trade offer/ }).click();
  await expect(title).toHaveCount(0);
  await page.reload();
  await expect(title).toHaveCount(0);
});

test("scoreboard and paired lineup groups fit the viewport in every score state", async ({ page }) => {
  for (const state of [
    { homeScore: null, awayScore: null, isComplete: false, scoreCorrectedAt: null, label: "Scheduled" },
    { homeScore: 16.25, awayScore: 8, isComplete: false, scoreCorrectedAt: null, label: "Provisional" },
    { homeScore: 16.25, awayScore: 8, isComplete: true, scoreCorrectedAt: null, label: "Final" },
    { homeScore: 17.25, awayScore: 8, isComplete: true, scoreCorrectedAt: new Date(), label: "Final · Stat-corrected" },
  ]) {
    const { label, ...data } = state;
    await prisma.matchup.update({ where: { id: "f5-matchup" }, data });
    await page.goto(`${league}/matchups`);
    await expect(page.getByText(label, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
    await page.locator("main").getByRole("link").filter({ hasText: "View matchup" }).click();
    await expect(page.getByText(label, { exact: true })).toBeVisible();
    const sides = page.locator(".matchup-side");
    await expect(sides).toHaveCount(2);
    const left = await sides.nth(0).boundingBox();
    const right = await sides.nth(1).boundingBox();
    expect(left && right && left.x + left.width <= right.x && left.y === right.y).toBeTruthy();
    const bench = page.getByRole("heading", { name: "Bench (non-scoring)" });
    const firstBench = await bench.nth(0).boundingBox();
    const secondBench = await bench.nth(1).boundingBox();
    expect(firstBench?.y).toBe(secondBench?.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
  }
  await page.goto(ownTeam);
  await expect(page.getByRole("heading", { name: "Weekly Lineup", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
});

test("full-width lineup rows expose all default slots and autosave eligible swaps without losing failed edits", async ({ page }) => {
  const players = [
    { externalPlayerId: "d2-rb-start", position: "RB" as const, slot: "RB" as const },
    { externalPlayerId: "d2-rb-bench", position: "RB" as const, slot: "BENCH" as const },
    { externalPlayerId: "d2-wr-bench", position: "WR" as const, slot: "BENCH" as const },
    { externalPlayerId: "d2-te-bench", position: "TE" as const, slot: "BENCH" as const },
  ];
  await prisma.rosterSlot.createMany({ data: players.map(({ slot, ...player }) => ({
    ...player, teamId: "f5-home", slotType: slot === "BENCH" ? "BENCH" : "STARTER", acquiredVia: "DRAFT",
  })) });
  await prisma.lineupSnapshot.createMany({ data: [
    { externalPlayerId: "101", position: "QB", slot: "QB", teamId: "f5-home", season, week: 1 },
    ...players.map((player) => ({ ...player, teamId: "f5-home", season, week: 1 })),
  ] });
  await page.goto(ownTeam);
  const lineup = page.locator(".lineup-section");
  await expect(lineup.locator('.lineup-row[data-slot="RB"]')).toHaveCount(2);
  await expect(lineup.locator('.lineup-row[data-slot="WR"]')).toHaveCount(2);
  const row = (id: string) => lineup.locator(`.lineup-row[data-player-id="${id}"]`);
  const putRequests: string[] = [];
  page.on("request", (request) => { if (request.method() === "PUT" && request.url().includes("/lineup?")) putRequests.push(request.url()); });

  await lineup.getByRole("button", { name: "Swap d2-rb-start", exact: true }).click();
  await expect(lineup.getByRole("button", { name: "Swap in d2-rb-bench for RB 1", exact: true })).toBeVisible();
  await expect(lineup.getByRole("button", { name: /Swap in d2-wr-bench/ })).toHaveCount(0);
  await lineup.getByRole("button", { name: "Swap in d2-rb-bench for RB 1", exact: true }).click();
  await expect(lineup.getByRole("status")).toHaveText("Lineup saved.");
  expect(putRequests).toHaveLength(1);
  await page.reload();
  await expect(row("d2-rb-bench")).toHaveAttribute("data-slot", "RB");
  await expect(row("d2-rb-start")).toHaveAttribute("data-slot", "BENCH");

  await lineup.getByRole("button", { name: "Fill FLEX", exact: true }).click();
  for (const id of ["d2-rb-start", "d2-wr-bench", "d2-te-bench"]) {
    await expect(lineup.getByRole("button", { name: `Swap in ${id} for FLEX`, exact: true })).toBeVisible();
  }
  await expect(lineup.getByRole("button", { name: "Swap in Avery Alpha for FLEX", exact: true })).toHaveCount(0);
  await lineup.getByRole("button", { name: "Swap in d2-te-bench for FLEX", exact: true }).click();
  await expect(row("d2-te-bench")).toHaveAttribute("data-slot", "FLEX");

  const rejectSwap = (route: import("@playwright/test").Route) => route.request().method() === "PUT"
    ? route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "Player locked at kickoff. Reload and try again." }) })
    : route.continue();
  await page.route("**/lineup?**", rejectSwap);
  await lineup.getByRole("button", { name: "Swap d2-te-bench", exact: true }).click();
  await lineup.getByRole("button", { name: "Swap in d2-wr-bench for FLEX", exact: true }).click();
  await expect(lineup.getByRole("alert")).toHaveText("Player locked at kickoff. Reload and try again.");
  await expect(row("d2-te-bench")).toHaveAttribute("data-slot", "FLEX");
  await expect(row("d2-wr-bench")).toHaveAttribute("data-slot", "BENCH");
  await page.unroute("**/lineup?**", rejectSwap);
  await lineup.getByRole("button", { name: "Swap in d2-wr-bench for FLEX", exact: true }).click();
  await expect(row("d2-wr-bench")).toHaveAttribute("data-slot", "FLEX");
  await page.reload();
  await expect(row("d2-wr-bench")).toHaveAttribute("data-slot", "FLEX");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
  const widths = await lineup.locator(".lineup-row").evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().width));
  expect(new Set(widths).size).toBe(1);
});

test("a kickoff race refreshes the swap picker and names the rejected player", async ({ page }) => {
  await prisma.rosterSlot.create({ data: {
    teamId: "f5-home", externalPlayerId: "103", position: "WR", slotType: "BENCH", acquiredVia: "DRAFT",
  } });
  await prisma.lineupSnapshot.createMany({ data: [
    { teamId: "f5-home", externalPlayerId: "101", position: "QB", slot: "QB", season, week: 1 },
    { teamId: "f5-home", externalPlayerId: "103", position: "WR", slot: "BENCH", season, week: 1 },
  ] });
  await page.goto(ownTeam);
  const lineup = page.locator(".lineup-section");
  await lineup.getByRole("button", { name: "Fill FLEX", exact: true }).click();
  const candidate = lineup.getByRole("button", { name: "Swap in Casey Claim for FLEX", exact: true });
  await expect(candidate).toBeVisible();
  await prisma.game.create({ data: {
    externalGameId: "d2-kickoff-race", season, week: 1, homeTeam: "BUF", awayTeam: "KC",
    kickoff: new Date(Date.now() - 60_000), status: "IN_PROGRESS",
  } });
  await candidate.click();
  await expect(lineup.getByRole("alert")).toContainText("Casey Claim");
  await expect(candidate).toHaveCount(0);
  await expect(lineup.locator('.lineup-row[data-player-id="103"]')).toHaveAttribute("data-slot", "BENCH");
  await expect(lineup.getByRole("button", { name: "Swap Casey Claim", exact: true })).toBeDisabled();
});
