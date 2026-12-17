import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(), alerts: vi.fn(),
  user: { findUnique: vi.fn(), update: vi.fn() },
  inboxRead: { findMany: vi.fn(), createMany: vi.fn() },
  inboxDismissal: { createMany: vi.fn() },
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/inbox", () => ({ getInboxAlerts: mocks.alerts }));
vi.mock("@/lib/prisma", () => ({ default: mocks }));

import { GET, PATCH } from "@/app/api/inbox/route";

const alert = { key: "trade:one", title: "Trade offer", href: "/leagues/one/trades", leagueName: "League" };
const patch = (body: unknown) => PATCH(new Request("http://localhost/api/inbox", {
  method: "PATCH", body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue({ user: { email: "owner@example.test" } });
  mocks.user.findUnique.mockResolvedValue({ id: "owner", inboxEnabled: true });
  mocks.alerts.mockResolvedValue([alert]);
  mocks.inboxRead.findMany.mockResolvedValue([]);
});

describe("personal inbox read receipts", () => {
  it("requires authentication for reading and changing alerts", async () => {
    mocks.session.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect((await patch({ read: alert.key })).status).toBe(401);
    expect(mocks.alerts).not.toHaveBeenCalled();
  });

  it("scopes receipts to the viewer and labels unseen versus read alerts", async () => {
    mocks.alerts.mockResolvedValue([alert, { ...alert, key: "waiver:two" }]);
    mocks.inboxRead.findMany.mockResolvedValue([{ alertKey: alert.key }]);
    expect(await (await GET()).json()).toMatchObject({
      alerts: [{ key: alert.key, read: true }, { key: "waiver:two", read: false }],
    });
    expect(mocks.inboxRead.findMany).toHaveBeenCalledWith({
      where: { userId: "owner", alertKey: { in: [alert.key, "waiver:two"] } }, select: { alertKey: true },
    });
  });

  it("marks an eligible alert read idempotently without dismissing it", async () => {
    expect((await patch({ read: alert.key })).ok).toBe(true);
    expect(mocks.inboxRead.createMany).toHaveBeenCalledWith({
      data: [{ userId: "owner", alertKey: alert.key }], skipDuplicates: true,
    });
    expect(mocks.inboxDismissal.createMany).not.toHaveBeenCalled();
  });

  it("does not create receipts for another user's or no-longer-actionable alerts", async () => {
    await patch({ read: "trade:someone-else" });
    expect(mocks.inboxRead.createMany).not.toHaveBeenCalled();
    mocks.user.findUnique.mockResolvedValue({ id: "owner", inboxEnabled: false });
    await patch({ read: alert.key });
    expect(mocks.inboxRead.createMany).not.toHaveBeenCalled();
  });

  it("keeps dismissals separate from read state and rejects malformed actions", async () => {
    await patch({ dismiss: alert.key });
    expect(mocks.inboxDismissal.createMany).toHaveBeenCalledWith({
      data: [{ userId: "owner", alertKey: alert.key }], skipDuplicates: true,
    });
    for (const body of [null, {}, { read: "" }, { read: "a".repeat(161) }]) {
      expect((await patch(body)).status).toBe(400);
    }
  });

  it("does not fetch alerts or receipts when alerts are disabled", async () => {
    mocks.user.findUnique.mockResolvedValue({ id: "owner", inboxEnabled: false });
    expect(await (await GET()).json()).toEqual({ enabled: false, alerts: [] });
    expect(mocks.alerts).not.toHaveBeenCalled();
    expect(mocks.inboxRead.findMany).not.toHaveBeenCalled();
  });
});
