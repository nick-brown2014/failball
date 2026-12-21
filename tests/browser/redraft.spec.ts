import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { commissioner, league, manager, opponent, ownTeam, ownerName, password, prisma, season, seed } from "./fixtures";
import { startFeed } from "./feed";

async function login(page: Page, email = commissioner) {
  await page.goto("/auth/signin");
  await page.getByPlaceholder("Email address").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
}

async function sync(request: APIRequestContext, name: string, status = 200) {
  const response = await request.fetch(`/api/sync/${name}`, {
    method: name.startsWith("health") ? "GET" : "POST",
    headers: { "x-cron-secret": "local-f5-cron-secret" },
  });
  expect(response.status(), await response.text()).toBe(status);
  return response.json();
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

test("shows division leaders and overall standings without widening the mobile page", async ({ page }, info) => {
  await seed("score");
  const division = await prisma.division.create({
    data: { leagueId: "f5-league", name: "East" },
  });
  await prisma.team.update({ where: { id: "f5-home" }, data: { divisionId: division.id } });

  await login(page);
  await page.goto(`${league}/standings`);
  const mobile = info.project.name === "390px";
  const standings = mobile ? "list" : "table";
  await expect(page.getByRole("heading", { name: "East", exact: true })).toBeVisible();
  const east = page.getByRole(standings, { name: "East standings" });
  await expect(page.getByText(/Rankings begin after the first completed matchup/)).toBeVisible();
  await expect(east.getByText("DIV", { exact: true })).toHaveCount(0);
  await prisma.matchup.update({ where: { id: "f5-matchup" }, data: { isComplete: true, homeScore: 20, awayScore: 10 } });
  await page.reload();
  await expect(east.getByText("DIV", { exact: true })).toBeVisible();
  await expect(east.getByText("PF", { exact: true })).toBeInViewport();
  await expect(east.getByText("PA", { exact: true })).toBeInViewport();
  const unassigned = page.getByRole(standings, { name: "No Division standings" });
  await expect(unassigned.getByText(opponent, { exact: true })).toBeVisible();
  await expect(unassigned.getByText("DIV", { exact: true })).toHaveCount(0);
  const overall = page.getByRole(standings, { name: "Overall standings" });
  await expect(overall.getByText("Alpha Home Team")).toBeVisible();
  await expect(overall.getByText(opponent, { exact: true })).toBeVisible();
  if (mobile) {
    await expect(east.getByRole("link", { name: "Alpha Home Team" })).toHaveAttribute("href", ownTeam);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  }
  if (process.env.F5_SCREENSHOTS) {
    await page.screenshot({ path: `${process.env.F5_SCREENSHOTS}/divisions-${info.project.name}.png`, fullPage: true });
  }
});

test("manager joins and both teams draft", async ({ page, context }) => {
  await seed("join");
  const owner = await context.browser()!.newContext({
    baseURL: "http://localhost:3145",
    viewport: page.viewportSize(),
  });
  try {
    await owner.route(/^(?!http:\/\/localhost:3145\/)/, (route) => route.abort());
    const commissionerPage = await owner.newPage();
    await login(page, manager);
    await page.goto("/leagues/join");
    await page.getByLabel("Invite code").fill("F5DRAFT1");
    await page.getByLabel("Team name").fill(opponent);
    await page.getByRole("button", { name: "Join League", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(league));

    await login(commissionerPage);
    const visitor = await prisma.team.findUniqueOrThrow({
      where: { userId_leagueId: { userId: "f5-manager", leagueId: "f5-league" } },
    });
    await prisma.draft.create({ data: {
      leagueId: "f5-league", totalRounds: 1, secondsPerPick: 360,
      draftOrder: { create: [{ teamId: "f5-home", position: 1 }, { teamId: visitor.id, position: 2 }] },
    } });

    await commissionerPage.goto(`${league}/draft`);
    await commissionerPage.getByRole("button", { name: "Start draft", exact: true }).click();
    await commissionerPage.getByRole("button", { name: /^Avery Alpha/ }).click();
    await commissionerPage.getByRole("button", { name: "Draft Avery Alpha", exact: true }).click();
    await expect(commissionerPage.getByText(/Pick 2/).first()).toBeVisible();
    await page.goto(`${league}/draft`);
    await page.getByRole("button", { name: /^Blake Bravo/ }).click();
    await page.getByRole("button", { name: "Draft Blake Bravo", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Draft recap" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Resulting rosters" })).toBeVisible();
    expect(await prisma.rosterSlot.count({ where: { teamId: visitor.id, externalPlayerId: "102" } })).toBe(1);
  } finally {
    await owner.close();
  }
});

test("lifecycle, correction, trade visibility and personal action inbox", async ({ page, request }, info) => {
  await seed("claim");
  await prisma.user.update({ where: { id: "f5-owner" }, data: { inboxEnabled: true } });
  await prisma.leagueSettings.update({
    where: { leagueId: "f5-league" }, data: { regularSeasonWeeks: 2, playoffTeams: 2 },
  });
  const scheduledAt = new Date(Date.now() + 3_600_000);
  const draft = await prisma.draft.create({
    data: { leagueId: "f5-league", scheduledAt, totalRounds: 1, secondsPerPick: 300,
      draftOrder: { create: [{ teamId: "f5-home", position: 1 }, { teamId: "f5-away", position: 2 }] } },
  });
  const trade = await prisma.trade.create({
    data: { leagueId: "f5-league", proposingTeamId: "f5-away", receivingTeamId: "f5-home",
      proposedById: "f5-manager", expiresAt: scheduledAt },
  });
  const outgoing = { leagueId: "f5-league", proposingTeamId: "f5-home", receivingTeamId: "f5-away", proposedById: "f5-owner" };
  await prisma.trade.create({ data: { ...outgoing, expiresAt: scheduledAt } });
  await prisma.trade.create({ data: { ...outgoing, expiresAt: new Date(Date.now() - 1000) } });
  await prisma.waiverClaim.create({
    data: { leagueId: "f5-league", teamId: "f5-home", externalPlayerId: "103",
      priority: 1, week: 1, status: "FAILED", failureReason: "Another team had priority", processedAt: new Date() },
  });
  feed.state.kickoff = scheduledAt;
  await sync(request, `schedule?season=${season}`);
  await login(page);
  const capture = async (surface: string) => {
    if (process.env.F7_SCREENSHOTS) {
      await page.screenshot({ path: `${process.env.F7_SCREENSHOTS}/${surface}-${info.project.name}.png`, fullPage: true });
    }
    if (info.project.name === "390px") {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    }
  };
  await page.getByRole("link", { name: "Action inbox" }).click();
  await expect(page.getByRole("link", { name: /trade offer awaiting/i })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Waiver claim unsuccessful" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Draft starts soon" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Week 1 lineup reminder" })).toBeVisible();
  await capture("inbox");
  await page.getByRole("button", { name: /Dismiss: Trade offer/i }).click();
  await expect(page.getByRole("link", { name: /trade offer awaiting/i })).toHaveCount(0);
  await page.reload();
  const preference = page.getByRole("checkbox", { name: /Enable in-app alerts/ });
  await expect(preference).toBeChecked();
  await expect(page.getByRole("link", { name: /trade offer awaiting/i })).toHaveCount(0);
  await preference.click();
  await expect(page.getByText("In-app alerts are off.")).toBeVisible();
  await expect(preference).not.toBeChecked();
  await preference.click();
  await expect(preference).toBeChecked();
  await expect(page.getByRole("link", { name: "Waiver claim unsuccessful" })).toBeVisible();
  expect(await prisma.user.findUnique({ where: { id: "f5-owner" }, select: { emailNotificationsEnabled: true } }))
    .toEqual({ emailNotificationsEnabled: false });

  await page.goto(`${league}/trades`);
  await expect(page.getByText("Expired", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(page.getByText("Withdrawn", { exact: true })).toBeVisible();
  expect(await prisma.trade.findUnique({ where: { id: trade.id } })).toMatchObject({ status: "PENDING" });
  await capture("trade-status");

  await page.goto(`${league}/overview`);
  await expect(page.locator("header").getByText("Preseason", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start next season" })).toHaveCount(0);
  await page.goto(`${league}/standings`);
  await expect(page.getByText(/Rankings begin after the first completed matchup/)).toBeVisible();
  await expect(page.getByText(/playoff spot/i)).toHaveCount(0);

  await page.goto(`${league}/draft`);
  await page.getByRole("button", { name: "Start draft", exact: true }).click();
  await page.getByRole("button", { name: /^Casey Claim/ }).click();
  await page.getByRole("button", { name: "Draft Casey Claim", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Correct the latest pick" })).toBeVisible();
  await page.reload();
  await expect(page.locator("header").getByText("Drafting", { exact: true })).toBeVisible();
  await page.getByLabel("Reason (shown in league activity)").fill("Selected the wrong player");
  await capture("draft-correction");
  await page.getByRole("button", { name: "Undo latest pick" }).click();
  await expect(page.getByText(/Draft paused/i).first()).toBeVisible();
  expect(await prisma.draftPick.count({ where: { draftId: draft.id } })).toBe(0);

  await prisma.matchup.update({ where: { id: "f5-matchup" }, data: { isComplete: true, homeScore: 20, awayScore: 10 } });
  await page.goto(`${league}/standings`);
  await expect(page.locator("header").getByText("In season", { exact: true })).toBeVisible();
  const standings = info.project.name === "390px" ? page.getByRole("list", { name: "Standings" }) : page.getByRole("table");
  await expect(standings.getByText("Projected playoff spot", { exact: true })).toHaveCount(2);
  await expect(standings.getByText("Projected playoff spot", { exact: true }).first()).toHaveAttribute("data-tone", "provisional");
  await capture("standings-projected");
  await prisma.matchup.create({ data: {
    leagueId: "f5-league", season, week: 2, homeTeamId: "f5-home", awayTeamId: "f5-away",
    isComplete: true, homeScore: 10, awayScore: 20,
  } });
  await page.reload();
  await expect(standings.getByText("Clinched playoff spot", { exact: true })).toHaveCount(2);
  await expect(standings.getByText("Clinched playoff spot", { exact: true }).first()).toHaveAttribute("data-tone", "final");
  await capture("standings-clinched");

  const championship = await prisma.matchup.create({ data: {
    leagueId: "f5-league", season, week: 15, homeTeamId: "f5-home", awayTeamId: "f5-away",
    isPlayoff: true, playoffRound: "CHAMPIONSHIP",
  } });
  await page.goto(`${league}/overview`);
  await expect(page.locator("header").getByText("Playoffs", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start next season" })).toHaveCount(0);
  await prisma.matchup.update({ where: { id: championship.id }, data: { isComplete: true, homeScore: 21, awayScore: 7 } });
  await page.reload();
  await expect(page.locator("header").getByText("Complete", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start next season" })).toBeVisible();
  await page.goto(`${league}/history`);
  await page.getByRole("button", { name: `Archive season ${season}` }).click();
  const allTime = page.getByRole("heading", { name: "All-time records" }).locator("xpath=..");
  await expect(allTime.getByRole("row").filter({ hasText: "Alpha Home Team" })).toBeVisible();
  expect(await allTime.evaluate((section) => section.scrollWidth)).toBe(await allTime.evaluate((section) => section.clientWidth));
});

test("lineup saves before kickoff and locks after kickoff", async ({ page, request }, info) => {
  await seed("lineup");
  await sync(request, `schedule?season=${season}`);
  await login(page);
  await page.goto(ownTeam);
  const lineup = page.locator("section").filter({ has: page.getByRole("heading", { name: "Weekly Lineup" }) });
  const playerRow = lineup.locator('.lineup-row[data-player-id="101"]');
  await expect(playerRow).toHaveAttribute("data-slot", "BENCH");
  if (info.project.name === "390px") {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    if (process.env.F5_SCREENSHOTS) {
      await page.screenshot({ path: `${process.env.F5_SCREENSHOTS}/team-after.png`, fullPage: true });
    }
  }
  const saved = page.waitForResponse((response) => response.url().includes("/lineup?") && response.request().method() === "PUT");
  await lineup.getByRole("button", { name: "Fill QB", exact: true }).click();
  await lineup.getByRole("button", { name: "Swap in Avery Alpha for QB", exact: true }).click();
  expect((await saved).ok()).toBeTruthy();
  await page.reload();
  await expect(playerRow).toHaveAttribute("data-slot", "QB");

  feed.state.kickoff = new Date("2020-09-06T17:00:00Z");
  feed.state.gameStatus = "InProgress";
  await sync(request, `schedule?season=${season}`);
  await page.reload();
  await expect(lineup.getByRole("button", { name: "Swap Avery Alpha", exact: true })).toBeDisabled();
  await expect(lineup.getByLabel("Locked")).toBeVisible();
});

test("renders a two-week playoff series and consolation on overview and standings", async ({ page }, info) => {
  await seed("score");
  await prisma.leagueSettings.update({
    where: { leagueId: "f5-league" },
    data: { regularSeasonWeeks: 1, playoffTeams: 2, playoffStartWeek: 15, championshipWeeks: 2, playoffReseed: false, playoffConsolation: true },
  });
  for (const suffix of ["a", "b"]) {
    const id = `f5-consolation-${suffix}`;
    await prisma.user.upsert({ where: { id }, create: { id, email: `${id}@example.test` }, update: {} });
    await prisma.team.create({ data: { id, leagueId: "f5-league", userId: id, name: `Consolation Team ${suffix.toUpperCase()}` } });
  }
  const division = await prisma.division.create({
    data: { leagueId: "f5-league", name: "East" },
  });
  await prisma.team.update({ where: { id: "f5-consolation-a" }, data: { divisionId: division.id } });
  await prisma.matchup.update({
    where: { id: "f5-matchup" },
    data: { homeScore: 10, awayScore: 5, isComplete: true },
  });
  await prisma.matchup.create({ data: {
    leagueId: "f5-league", season, week: 1, homeTeamId: "f5-consolation-a", awayTeamId: "f5-consolation-b",
    homeScore: 2, awayScore: 8, isComplete: true,
  } });
  await login(page);
  await page.goto(`${league}/overview`);
  const standings = page.getByRole("heading", { name: "League Standings" }).locator("xpath=..");
  await expect(standings.getByRole("row").filter({ hasText: "Consolation Team A" }).getByText("Clinched playoff spot", { exact: true })).toBeVisible();
  await expect(standings.getByRole("row").filter({ hasText: "Consolation Team B" }).getByText("Clinched playoff spot", { exact: true })).toHaveCount(0);
  await expect(standings.getByRole("row").filter({ hasText: opponent }).getByText("Clinched playoff spot", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Generate bracket", exact: true }).click();
  const overview = page.getByRole("heading", { name: "Playoffs", exact: true }).locator("xpath=ancestor::section");
  await expect(overview.getByRole("heading", { name: /Championship\s*W15–16/ })).toBeVisible();
  const firstLeg = await prisma.matchup.findFirstOrThrow({
    where: { leagueId: "f5-league", playoffRound: "CHAMPIONSHIP", week: 15 },
  });
  expect(firstLeg.homeTeamId).toBe("f5-consolation-a");
  expect(firstLeg.awayTeamId).toBe("f5-home");
  await prisma.matchup.update({
    where: { id: firstLeg.id },
    data: { homeScore: 12, awayScore: 7, isComplete: true },
  });
  await page.reload();
  await expect(page.locator("header").getByText("Playoffs", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start next season" })).toHaveCount(0);
  for (const surface of ["overview", "standings"]) {
    if (surface === "standings") await page.goto(`${league}/standings`);
    const bracket = page.getByRole("heading", { name: "Playoffs", exact: true }).locator("xpath=ancestor::section");
    await expect(bracket.getByText(/fixed bracket.*two-week championship.*consolation bracket/)).toBeVisible();
    await expect(bracket.getByText("In progress", { exact: true })).toBeVisible();
    await expect(bracket.getByText("12.0", { exact: true })).toBeVisible();
    const consolation = bracket.getByRole("heading", { name: /Consolation\s*W15/ });
    await expect(consolation).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
    if (process.env.F5_SCREENSHOTS) {
      await bracket.screenshot({ path: `${process.env.F5_SCREENSHOTS}/playoffs-${surface}-${info.project.name}.png` });
    }
    if (info.project.name === "390px") {
      expect(await bracket.evaluate((section) => section.scrollWidth)).toBe(await bracket.evaluate((section) => section.clientWidth));
      await consolation.scrollIntoViewIfNeeded();
      await expect(consolation).toBeInViewport();
    }
  }
});

test("manager submits a claim and completes a trade without a warm full-player fetch", async ({ page, request }) => {
  await seed("claim");
  const drop = await prisma.transaction.create({
    data: {
      leagueId: "f5-league", teamId: "f5-away", type: "DROP", externalPlayerId: "103",
      action: "Dropped Casey Claim", week: 1, season,
    },
  });
  await login(page);
  await page.goto(`${league}/waivers`);
  const candidate = page.getByRole("listitem").filter({ hasText: "Casey Claim" });
  await expect(candidate).toBeVisible();
  expect(feed.state.playerFetches).toBe(1);
  feed.state.playersFail = true;
  await sync(request, "players", 502);
  await page.reload();
  await expect(candidate).toBeVisible();
  const health = await sync(request, `health?season=${season}&week=1`);
  expect(health.players).toMatchObject({ freshness: "fresh", lastAttempt: "failed" });
  expect(feed.state.playerFetches).toBe(2);
  await candidate.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("button", { name: "Submit claim" }).click();
  await expect(page.getByText(/claim submitted/i)).toBeVisible();
  await prisma.transaction.update({
    where: { id: drop.id },
    data: { processedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) },
  });
  await page.getByRole("button", { name: "Process eligible waivers" }).click();
  await expect(page.getByText("APPROVED", { exact: true })).toBeVisible();

  await page.goto(`${league}/trades/new`);
  await page.getByLabel("Proposing team").selectOption("f5-home");
  await page.getByLabel("Receiving team").selectOption("f5-away");
  await page.getByLabel("Players you send").selectOption("103");
  await page.getByLabel("Players you receive").selectOption("102");
  await page.getByRole("button", { name: "Submit trade proposal" }).click();
  await expect(page.getByText("PENDING", { exact: true })).toBeVisible();
  await page.context().clearCookies();
  await login(page, manager);
  await page.goto(`${league}/trades`);
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(page.getByText("COMPLETED", { exact: true })).toBeVisible();
  expect(await prisma.rosterSlot.count({ where: { teamId: "f5-away", externalPlayerId: "103" } })).toBe(1);
  expect(feed.state.playerFetches).toBe(2);
});

test("scores from the fake feed, reports failures separately, and finalizes standings", async ({ page, request }, info) => {
  await seed("score");
  feed.state.kickoff = new Date("2020-09-06T17:00:00Z");
  feed.state.gameStatus = "InProgress";
  await sync(request, `schedule?season=${season}`);
  await login(page);
  const connected = page.waitForResponse((response) => response.url().includes("/api/live/stream?") && response.ok());
  await page.goto(`${league}/matchups/f5-matchup`);
  await expect(page.getByText("Scheduled", { exact: true })).toBeVisible();
  await connected;
  feed.state.deliveryFails = true;
  await sync(request, "live");
  await expect(page.getByText("Provisional", { exact: true })).toBeVisible();
  await expect(page.getByText("6.00", { exact: true }).first()).toBeVisible();
  feed.state.chartingFails = true;
  const week = `season=${season}&week=1`;
  await sync(request, `charting?${week}`, 502);
  const health = await sync(request, `health?${week}`);
  expect(health.feed).toEqual([expect.objectContaining({ freshness: "fresh", stalled: false })]);
  expect(health.delivery.status).toBe("failed");
  expect(health.reconciliation.status).toBe("failed");
  await prisma.syncHealth.update({
    where: { key: "feed:1010" },
    data: { changedAt: new Date("2020-09-06T17:10:00Z") },
  });
  const stalled = await sync(request, `health?${week}`);
  expect(stalled.feed).toEqual([expect.objectContaining({ freshness: "fresh", stalled: true })]);

  feed.state.deliveryFails = false;
  feed.state.chartingFails = false;
  feed.state.gameStatus = "Final";
  await sync(request, `schedule?season=${season}`);
  expect((await sync(request, `finalize?${week}&requireFinalStats=1`)).weeksFinalized).toBe(0);
  await sync(request, `charting?${week}`);
  expect((await sync(request, `finalize?${week}&requireFinalStats=1`)).weeksFinalized).toBe(1);
  const recovered = await sync(request, `health?${week}`);
  expect(recovered.delivery.status).toBe("delivered");
  expect(recovered.reconciliation.status).toBe("succeeded");
  await page.reload();
  await expect(page.getByText("Final", { exact: true })).toBeVisible();
  await page.goto(`${league}/standings`);
  await expect(page.getByRole("heading", { name: "Standings" })).toBeVisible();
  const standings = info.project.name === "390px"
    ? page.getByRole("list", { name: "Standings" })
    : page.getByRole("table");
  await expect(standings.getByText("6.0", { exact: true })).toHaveCount(2);
  await expect(standings.getByText("PF", { exact: true }).first()).toBeInViewport();
  await expect(standings.getByText("PA", { exact: true }).first()).toBeInViewport();
  const header = page.locator("header");
  const label = await header.getByText(`Season ${season}`, { exact: true }).boundingBox();
  const contact = await header.getByRole("link", { name: "Contact", exact: true }).boundingBox();
  expect(label && contact && (label.y + label.height <= contact.y || label.x + label.width <= contact.x)).toBeTruthy();
  await expect(header.getByRole("button", { name: new RegExp(ownerName) })).toBeInViewport();
  if (info.project.name === "390px") {
    const toggle = header.getByRole("button", { name: "Toggle league navigation" });
    await toggle.click();
    await expect(header.getByRole("link", { name: "Standings", exact: true })).toBeVisible();
    await toggle.click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    if (process.env.F5_SCREENSHOTS) {
      await header.screenshot({ path: `${process.env.F5_SCREENSHOTS}/header-after.png` });
      await page.screenshot({ path: `${process.env.F5_SCREENSHOTS}/standings-after.png` });
    }
  }
});
