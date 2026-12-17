import { expect, test } from "@playwright/test";
import { commissioner, league, ownTeam, password, prisma, seed } from "./fixtures";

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
