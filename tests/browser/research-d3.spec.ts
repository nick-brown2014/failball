import { expect, test } from "@playwright/test";
import { commissioner, league, password, prisma, seed } from "./fixtures";

test.afterAll(async () => prisma.$disconnect());

async function assertNoOverflow(page: import("@playwright/test").Page) {
  const scrollWidth = await page.evaluate(
    () => document.documentElement.scrollWidth,
  );
  expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()!.width);
}

test("D3 draft, research, waivers, compare drawer, and trade surfaces render without overflow", async ({
  page,
}, info) => {
  await seed("claim");
  await prisma.transaction.create({
    data: {
      leagueId: "f5-league",
      teamId: "f5-away",
      type: "DROP",
      externalPlayerId: "103",
      action: "Dropped Casey Claim",
      week: 1,
      season: 2090,
    },
  });

  await page.goto("/auth/signin");
  await page.getByPlaceholder("Email address").fill(commissioner);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  // 1. Free Agents + Watchlist Compare Drawer
  await page.goto(`${league}/free-agents`);
  await expect(page.getByRole("heading", { name: "Free Agents" })).toBeVisible();
  await assertNoOverflow(page);
  await page.getByPlaceholder("Search by name").fill("Casey Claim");
  await expect(page.getByText("Casey Claim")).toBeVisible();
  await page
    .getByRole("button", { name: "Save Casey Claim to watchlist" })
    .click();
  await expect(
    page.getByRole("button", { name: "Compare Watchlist (1)" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Compare Watchlist (1)" }).click();
  const dialog = page.getByRole("dialog", { name: /Compare Watchlist/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Casey Claim")).toBeVisible();
  await assertNoOverflow(page);
  if (process.env.F5_SCREENSHOTS) {
    await page.screenshot({
      path: `${process.env.F5_SCREENSHOTS}/d3-compare-${info.project.name}.png`,
    });
  }
  await dialog.getByRole("button", { name: "Close" }).click();

  // 2. Waivers + Claim Summary & Roster Impact
  await page.goto(`${league}/waivers`);
  await expect(page.getByRole("heading", { name: "Waiver Wire" })).toBeVisible();
  await assertNoOverflow(page);
  await page.getByPlaceholder("Search players on waivers").fill("Casey");
  const claimRow = page
    .getByRole("listitem")
    .filter({ hasText: "Casey Claim" });
  await expect(claimRow).toBeVisible();
  await claimRow.getByRole("button", { name: "Select", exact: true }).click();
  await expect(page.getByText("Claim Casey Claim")).toBeVisible();
  await expect(page.getByText("Roster Impact")).toBeVisible();
  await assertNoOverflow(page);
  if (process.env.F5_SCREENSHOTS) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `${process.env.F5_SCREENSHOTS}/d3-waivers-${info.project.name}.png`,
      fullPage: true,
    });
  }

  // 3. Draft Rankings
  await page.goto(`${league}/draft/rankings`);
  await expect(
    page.getByRole("heading", { name: "Draft Rankings" }),
  ).toBeVisible();
  await assertNoOverflow(page);

  // 4. Mock Draft
  await page.goto(`${league}/draft/mock`);
  await expect(
    page.getByRole("heading", { name: "Mock Draft" }),
  ).toBeVisible();
  await assertNoOverflow(page);
  await page.getByRole("button", { name: "Start Mock Draft" }).click();
  await expect(page.getByText(/On the clock:/)).toBeVisible();
  await assertNoOverflow(page);
  if (process.env.F5_SCREENSHOTS) {
    await page.screenshot({
      path: `${process.env.F5_SCREENSHOTS}/d3-mock-draft-${info.project.name}.png`,
      fullPage: true,
    });
  }

  // 5. Trades + Trade Builder Roster Impact
  await page.goto(`${league}/trades`);
  await expect(page.getByRole("heading", { name: "Trades" })).toBeVisible();
  await assertNoOverflow(page);
  await page.goto(`${league}/trades/new`);
  await expect(
    page.getByRole("heading", { name: "Propose a trade" }),
  ).toBeVisible();
  await assertNoOverflow(page);

  // 6. Live Draft Room (in-progress)
  await seed("join");
  await page.goto("/auth/signin");
  await page.getByPlaceholder("Email address").fill(commissioner);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.goto(`${league}/draft`);
  await expect(
    page.getByRole("heading", { name: /Draft Room/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Create Draft" }).click();
  await page.getByRole("button", { name: "Start Draft" }).click();
  await expect(page.getByText(/on the clock/i).first()).toBeVisible();
  await assertNoOverflow(page);
  if (process.env.F5_SCREENSHOTS) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: `${process.env.F5_SCREENSHOTS}/d3-live-draft-${info.project.name}.png`,
      fullPage: true,
    });
  }
});
