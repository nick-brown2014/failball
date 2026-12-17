import { expect, test } from "@playwright/test";
import { commissioner, league, leagueName, ownerName, password, prisma, seed } from "./fixtures";

test.afterAll(async () => prisma.$disconnect());

test("paper-and-ink shell keeps long names, menus, and inbox usable without overflow", async ({ page, context }, info) => {
  await seed("score");
  await context.route(/^(?!http:\/\/localhost:3145\/)/, (route) => route.abort());
  // The identity is intentional in both OS appearances, not half light/half dark.
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/auth/signin");
  await page.getByPlaceholder("Email address").fill(commissioner);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your Leagues", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Action inbox", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
  await page.getByRole("button", { name: "Edit name" }).click();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  if (process.env.F5_SCREENSHOTS) await page.screenshot({ path: `${process.env.F5_SCREENSHOTS}/dashboard-${info.project.name}.png`, fullPage: true });

  // Use standings to exercise the shell without priming the shared player
  // directory cache before the player-research fixtures insert their records.
  await page.goto(`${league}/standings`);
  const header = page.locator("header");
  await expect(header.getByText(leagueName, { exact: true })).toBeVisible();
  await expect(header.getByText("Season 2090", { exact: true })).toBeVisible();
  await expect(header.locator(".ui-badge")).toBeVisible();
  await expect(header.getByRole("link", { name: "Action inbox", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
  await expect(page.getByRole("heading", { name: "Standings", exact: true })).toBeVisible();
  if (process.env.F5_SCREENSHOTS) await page.screenshot({ path: `${process.env.F5_SCREENSHOTS}/league-shell-${info.project.name}.png`, fullPage: true });

  const account = header.getByRole("button", { name: new RegExp(ownerName) });
  await account.click();
  await expect(header.getByRole("menuitem", { name: "Dashboard", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(account).toHaveAttribute("aria-expanded", "false");

  if (info.project.name === "390px") {
    const toggle = page.getByRole("button", { name: "Toggle league navigation" });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("navigation", { name: "League navigation" }).getByRole("link", { name: "Standings", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    if (process.env.F5_SCREENSHOTS) await page.screenshot({ path: `${process.env.F5_SCREENSHOTS}/league-mobile-menu.png`, fullPage: true });
    await page.keyboard.press("Escape");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  } else {
    await header.getByRole("button", { name: /^League ▾$/ }).click();
    await expect(header.getByRole("menuitem", { name: "League Home", exact: true })).toHaveAttribute("href", `${league}/overview`);
    await page.keyboard.press("Escape");
  }
  await header.getByRole("link", { name: "Action inbox", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Action inbox", exact: true })).toBeVisible();
});
