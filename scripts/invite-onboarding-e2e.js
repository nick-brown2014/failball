const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { join } = require("node:path");
const bcrypt = require("bcryptjs");
const { PrismaClient } = require("@prisma/client");
const { chromium } = require("playwright");

const origin = new URL(process.env.NEXTAUTH_URL || "http://localhost:3000");
const localHosts = ["localhost", "127.0.0.1"];
if (![origin, new URL(process.env.DATABASE_URL)].every((url) => localHosts.includes(url.hostname))) {
  throw new Error("Run only against a local Failball server and database.");
}

const db = new PrismaClient();
const stamp = randomUUID();
const email = (role) => `e2e-${role}-${stamp}@example.com`;
const password = "LocalE2e123!";
const code = (start) => stamp.replaceAll("-", "").slice(start, start + 8).toUpperCase();
const screenshot = async (page, name) => {
  if (process.env.E2E_SCREENSHOTS) {
    await page.screenshot({ path: join(process.env.E2E_SCREENSHOTS, `${name}.png`), fullPage: true });
  }
};

async function signIn(page, role) {
  await page.getByLabel("Email address").fill(email(role));
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function run() {
  let browser;
  let league;
  try {
    const hash = await bcrypt.hash(password, 10);
    const [owner] = await Promise.all(["owner", "guest", "other"].map((role) =>
      db.user.create({ data: { email: email(role), password: hash } }),
    ));
    league = await db.league.create({
      data: {
        name: "Invite E2E League", season: 2998, createdById: owner.id, maxTeams: 3,
        settings: { create: {} },
        memberships: { create: { userId: owner.id, role: "COMMISSIONER" } },
        teams: { create: { userId: owner.id, name: "Commissioner Team" } },
        invites: { create: [
          { createdById: owner.id, code: code(0) },
          { createdById: owner.id, code: code(8), expiresAt: new Date(0) },
        ] },
      },
    });
    browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
    const pageFor = async (permissions = []) => {
      const context = await browser.newContext({ baseURL: origin.href, permissions, viewport: { width: 1200, height: 800 } });
      const page = await context.newPage();
      page.setDefaultTimeout(30000);
      return page;
    };
    const overview = `/leagues/${league.id}/overview`;
    const commissioner = await pageFor(["clipboard-read", "clipboard-write"]);
    await commissioner.goto(overview);
    await signIn(commissioner, "owner");
    const commissionerChecklist = commissioner.getByRole("region", { name: "Preseason checklist" });
    await commissionerChecklist.getByText("Get the draft ready").waitFor();
    await commissionerChecklist.getByRole("button", { name: "Get invite link" }).click();
    await commissioner.getByRole("button", { name: "Copy invite link" }).click();
    const share = await commissioner.evaluate(() => navigator.clipboard.readText());
    const sharedUrl = new URL(share);
    assert.equal(sharedUrl.origin, origin.origin);
    assert.equal(sharedUrl.pathname, "/leagues/join");
    assert.match(sharedUrl.searchParams.get("code"), /^[A-Z0-9]{8}$/);
    await screenshot(commissioner, "failball-commissioner-checklist");
    console.log("PASS commissioner checklist and full invite link copied");

    const guest = await pageFor();
    await guest.goto(share);
    assert.equal(new URL(guest.url()).searchParams.get("callbackUrl"), sharedUrl.pathname + sharedUrl.search);
    await signIn(guest, "guest");
    await guest.waitForURL(share);
    assert.equal(await guest.getByLabel("Invite code").inputValue(), sharedUrl.searchParams.get("code"));
    await screenshot(guest, "failball-invite-prefill");
    await guest.getByLabel("Team name").fill("Existing Account Team");
    await guest.getByRole("button", { name: "Join League" }).click();
    await guest.waitForURL(`**${overview}`);
    const memberChecklist = guest.getByRole("region", { name: "Preseason checklist" });
    await memberChecklist.getByText("Set your first lineup").waitFor();
    assert.equal(await memberChecklist.getByText("Invite members").count(), 0);
    await screenshot(guest, "failball-member-checklist");
    await guest.goto(share);
    await guest.getByRole("alert").getByText("You are already a member of this league").waitFor();
    await guest.getByRole("link", { name: "Open league overview" }).click();
    await guest.waitForURL(`**${overview}`);
    console.log("PASS existing-account return, prefill, join, member checklist and already-joined link");

    const signup = await pageFor();
    await signup.goto(share);
    await signup.getByRole("link", { name: "Sign up" }).click();
    await signup.getByLabel("Name", { exact: true }).fill("New E2E Member");
    await signup.getByLabel("Email", { exact: true }).fill(email("new"));
    await signup.getByLabel("Password", { exact: true }).fill(password);
    await signup.getByRole("button", { name: "Sign Up", exact: true }).click();
    await signup.waitForURL(share);
    assert.equal(await signup.getByLabel("Invite code").inputValue(), sharedUrl.searchParams.get("code"));
    await signup.getByLabel("Team name").fill("New Account Team");
    await signup.getByRole("button", { name: "Join League" }).click();
    await signup.waitForURL(`**${overview}`);
    console.log("PASS signup, immediate authentication, invite resume and join");

    const other = await pageFor();
    await other.goto("/auth/signin?callbackUrl=%2F%2Fexample.com");
    await signIn(other, "other");
    await other.waitForURL(`**/dashboard`);
    await other.goto(share);
    await other.getByRole("alert").getByText("This league is full").waitFor();
    await other.goto(`/leagues/join?code=${code(8)}`);
    await other.getByRole("alert").getByText("This invite has expired").waitFor();
    console.log("PASS unsafe callback fallback and full/expired invite states");
  } finally {
    await browser?.close();
    if (league) await db.league.delete({ where: { id: league.id } });
    await db.user.deleteMany({ where: { email: { endsWith: `-${stamp}@example.com` } } });
    await db.$disconnect();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
