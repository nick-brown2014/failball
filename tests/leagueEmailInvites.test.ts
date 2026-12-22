import { type PrismaClient } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendLeagueInviteEmail } from "@/lib/email/notifications";
import { sendEmail } from "@/lib/email/send";
import {
  LeagueFullError,
  parseInviteEmails,
  remindPendingInvites,
  sendLeagueEmailInvites,
} from "@/lib/leagueEmailInvites";

vi.mock("@/lib/email/send", () => ({
  sendEmail: vi.fn(),
}));

const sendEmailMock = vi.mocked(sendEmail);
const appUrl = "https://failball.example";

const commissioner = { id: "commissioner-1", name: "Nick Boss", email: "nick@example.com" };

function makeDb({
  league = { name: "Basement Bowl", maxTeams: 12, _count: { teams: 3 } },
  members = [] as string[],
  emailInvites = [] as Array<Record<string, unknown>>,
  users = [] as Array<Record<string, unknown>>,
} = {}) {
  const tx = {
    leagueInvite: {
      create: vi.fn(async (args: { data: Record<string, unknown> }) => ({
        id: "invite-1",
        code: args.data.code,
      })),
    },
    leagueEmailInvite: {
      create: vi.fn(async (args: { data: Record<string, unknown> }) => ({
        id: "email-invite-1",
        ...args.data,
      })),
      update: vi.fn(async (args: { where: { id: string }; data: Record<string, unknown> }) => ({
        id: args.where.id,
        ...args.data,
      })),
    },
  };
  const db = {
    league: { findUnique: vi.fn(async () => league) },
    leagueMembership: {
      findMany: vi.fn(async () => members.map((email) => ({ user: { email } }))),
    },
    leagueEmailInvite: {
      findMany: vi.fn(async () => emailInvites),
      create: vi.fn(),
      update: vi.fn(async (args: { where: { id: string }; data: Record<string, unknown> }) => ({
        id: args.where.id,
        ...args.data,
      })),
    },
    user: {
      findUnique: vi.fn(async (args: { where: { id: string } }) =>
        args.where.id === commissioner.id
          ? { name: commissioner.name, email: commissioner.email }
          : null,
      ),
      findMany: vi.fn(async () => users),
    },
    $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  };
  return { db: db as unknown as PrismaClient, tx, mocks: db };
}

describe("parseInviteEmails", () => {
  it("splits mixed separators, lowercases, dedupes, and reports invalid entries", () => {
    const { emails, invalid } = parseInviteEmails(
      " Friend@Example.com, another@example.com; third@example.com\nFOURTH@example.com friend@example.com not-an-email @bad.com",
    );

    expect(emails).toEqual([
      "friend@example.com",
      "another@example.com",
      "third@example.com",
      "fourth@example.com",
    ]);
    expect(invalid).toEqual(["not-an-email", "@bad.com"]);
  });

  it("accepts an array of strings", () => {
    const { emails } = parseInviteEmails(["a@example.com", "b@example.com;c@example.com"]);
    expect(emails).toEqual(["a@example.com", "b@example.com", "c@example.com"]);
  });
});

describe("sendLeagueEmailInvites", () => {
  beforeEach(() => {
    sendEmailMock.mockReset();
    sendEmailMock.mockResolvedValue(true);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("reports already_member for league members and the commissioner without creating invites", async () => {
    const { db, mocks } = makeDb({ members: ["member@example.com"] });

    const { results } = await sendLeagueEmailInvites(db, {
      leagueId: "league-1",
      commissionerId: commissioner.id,
      emails: ["member@example.com", "nick@example.com"],
      appUrl,
    });

    expect(results).toEqual([
      { email: "member@example.com", status: "already_member" },
      { email: "nick@example.com", status: "already_member" },
    ]);
    expect(mocks.$transaction).not.toHaveBeenCalled();
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("reports already_invited for a pending email invite without resending", async () => {
    const { db, mocks } = makeDb({
      emailInvites: [{ id: "lei-1", email: "pending@example.com", acceptedAt: null }],
    });

    const { results } = await sendLeagueEmailInvites(db, {
      leagueId: "league-1",
      commissionerId: commissioner.id,
      emails: ["pending@example.com"],
      appUrl,
    });

    expect(results).toEqual([{ email: "pending@example.com", status: "already_invited" }]);
    expect(mocks.$transaction).not.toHaveBeenCalled();
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("creates a single-use invite, emails a join link, and records the send", async () => {
    const { db, tx, mocks } = makeDb();

    const { results } = await sendLeagueEmailInvites(db, {
      leagueId: "league-1",
      commissionerId: commissioner.id,
      emails: ["new@example.com"],
      appUrl,
    });

    expect(results).toEqual([{ email: "new@example.com", status: "sent" }]);
    expect(tx.leagueInvite.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          leagueId: "league-1",
          createdById: commissioner.id,
          maxUses: 1,
        }),
      }),
    );
    expect(tx.leagueEmailInvite.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          leagueId: "league-1",
          email: "new@example.com",
          inviteId: "invite-1",
          invitedById: commissioner.id,
        }),
      }),
    );
    expect(sendEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "new@example.com",
        subject: "Nick Boss invited you to Basement Bowl on Fantasy Failball",
        html: expect.stringContaining("https://failball.example/leagues/join?code="),
      }),
    );
    expect(mocks.leagueEmailInvite.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "email-invite-1" },
        data: expect.objectContaining({
          lastSentAt: expect.any(Date),
          sendCount: { increment: 1 },
        }),
      }),
    );
  });

  it("does not email an existing user who disabled notifications but keeps the invite", async () => {
    const { db, tx, mocks } = makeDb({
      users: [
        { email: "optout@example.com", name: "Olive Out", emailNotificationsEnabled: false },
      ],
    });

    const { results } = await sendLeagueEmailInvites(db, {
      leagueId: "league-1",
      commissionerId: commissioner.id,
      emails: ["optout@example.com"],
      appUrl,
    });

    expect(results).toEqual([
      { email: "optout@example.com", status: "not_sent", reason: "notifications_disabled" },
    ]);
    expect(tx.leagueEmailInvite.create).toHaveBeenCalled();
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(mocks.leagueEmailInvite.update).not.toHaveBeenCalled();
  });

  it("reports delivery_failed when sendEmail throws and still resolves", async () => {
    sendEmailMock.mockRejectedValue(new Error("resend down"));
    const { db } = makeDb();

    const { results } = await sendLeagueEmailInvites(db, {
      leagueId: "league-1",
      commissionerId: commissioner.id,
      emails: ["new@example.com"],
      appUrl,
    });

    expect(results).toEqual([
      { email: "new@example.com", status: "not_sent", reason: "delivery_failed" },
    ]);
  });

  it("throws LeagueFullError when the league has no open spots", async () => {
    const { db } = makeDb({
      league: { name: "Full Bowl", maxTeams: 12, _count: { teams: 12 } },
    });

    await expect(
      sendLeagueEmailInvites(db, {
        leagueId: "league-1",
        commissionerId: commissioner.id,
        emails: ["new@example.com"],
        appUrl,
      }),
    ).rejects.toThrow(LeagueFullError);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
});

describe("remindPendingInvites", () => {
  beforeEach(() => {
    sendEmailMock.mockReset();
    sendEmailMock.mockResolvedValue(true);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  const now = new Date("2026-12-22T12:00:00Z");

  it("skips invites sent within the last 24 hours with a cooldown status", async () => {
    const { db, mocks } = makeDb({
      emailInvites: [
        {
          id: "lei-1",
          email: "recent@example.com",
          acceptedAt: null,
          lastSentAt: new Date(now.getTime() - 60 * 60 * 1000),
          invite: { code: "ABC12345" },
        },
      ],
    });

    const { results } = await remindPendingInvites(db, {
      leagueId: "league-1",
      appUrl,
      now,
    });

    expect(results).toEqual([{ id: "lei-1", email: "recent@example.com", status: "cooldown" }]);
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(mocks.leagueEmailInvite.update).not.toHaveBeenCalled();
  });

  it("sends a reminder email for invites last sent over 24 hours ago", async () => {
    const { db, mocks } = makeDb({
      emailInvites: [
        {
          id: "lei-2",
          email: "stale@example.com",
          acceptedAt: null,
          lastSentAt: new Date(now.getTime() - 25 * 60 * 60 * 1000),
          sendCount: 1,
          invite: { code: "XYZ98765" },
        },
      ],
    });

    const { results } = await remindPendingInvites(db, {
      leagueId: "league-1",
      appUrl,
      now,
    });

    expect(results).toEqual([{ id: "lei-2", email: "stale@example.com", status: "sent" }]);
    expect(sendEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "stale@example.com",
        subject: "Reminder: your invite to Basement Bowl is waiting",
        html: expect.stringContaining("https://failball.example/leagues/join?code=XYZ98765"),
      }),
    );
    expect(mocks.leagueEmailInvite.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "lei-2" },
        data: expect.objectContaining({ sendCount: { increment: 1 } }),
      }),
    );
  });
});

describe("sendLeagueInviteEmail", () => {
  beforeEach(() => {
    sendEmailMock.mockReset();
    sendEmailMock.mockResolvedValue(true);
  });

  it("uses the invite subject and escapes HTML in names", async () => {
    await sendLeagueInviteEmail({
      to: "new@example.com",
      recipientName: "Riley <b>Receiver</b>",
      leagueName: "Bowl <script>alert(1)</script>",
      commissionerName: "Nick <Boss>",
      url: "https://failball.example/leagues/join?code=ABC12345",
      reminder: false,
    });

    expect(sendEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "new@example.com",
        subject: "Nick <Boss> invited you to Bowl <script>alert(1)</script> on Fantasy Failball",
      }),
    );
    const html = sendEmailMock.mock.calls[0][0].html;
    expect(html).toContain("Bowl &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Nick &lt;Boss&gt;");
    expect(html).toContain("Riley &lt;b&gt;Receiver&lt;/b&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("Join the league");
  });

  it("uses the reminder subject", async () => {
    await sendLeagueInviteEmail({
      to: "new@example.com",
      recipientName: null,
      leagueName: "Basement Bowl",
      commissionerName: "Nick Boss",
      url: "https://failball.example/leagues/join?code=ABC12345",
      reminder: true,
    });

    expect(sendEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "Reminder: your invite to Basement Bowl is waiting",
      }),
    );
    const html = sendEmailMock.mock.calls[0][0].html;
    expect(html).toContain("still waiting");
  });

  it("falls back to a generic commissioner name", async () => {
    await sendLeagueInviteEmail({
      to: "new@example.com",
      recipientName: null,
      leagueName: "Basement Bowl",
      commissionerName: null,
      url: "https://failball.example/leagues/join?code=ABC12345",
      reminder: false,
    });

    expect(sendEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: "Your commissioner invited you to Basement Bowl on Fantasy Failball",
      }),
    );
    const html = sendEmailMock.mock.calls[0][0].html;
    expect(html).toContain("Your commissioner invited you");
  });
});
