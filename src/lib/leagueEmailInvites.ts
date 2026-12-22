import { Prisma, type PrismaClient } from "@prisma/client";
import { sendLeagueInviteEmail } from "@/lib/email/notifications";
import { generateInviteCode, MAX_CODE_ATTEMPTS } from "@/lib/inviteCodes";
import { invitePath } from "@/lib/invites";

export const MAX_INVITES_PER_REQUEST = 20;
export const REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class LeagueFullError extends Error {
  constructor() {
    super("This league is full");
    this.name = "LeagueFullError";
  }
}

export type InviteEmailStatus =
  | "sent"
  | "already_member"
  | "already_invited"
  | "not_sent";

export type InviteEmailSkipReason =
  | "notifications_disabled"
  | "email_unavailable"
  | "delivery_failed";

export interface InviteEmailResult {
  email: string;
  status: InviteEmailStatus;
  reason?: InviteEmailSkipReason;
}

export interface RemindInviteResult {
  id: string;
  email: string;
  status: "sent" | "cooldown" | "not_sent";
  reason?: InviteEmailSkipReason;
}

export interface PendingEmailInvite {
  id: string;
  email: string;
  path: string;
  sendCount: number;
  lastSentAt: Date | null;
  createdAt: Date;
}

export function parseInviteEmails(input: string | string[]): {
  emails: string[];
  invalid: string[];
} {
  const values = Array.isArray(input) ? input : [input];
  const tokens = values
    .flatMap((value) => String(value).split(/[\s,;]+/))
    .map((token) => token.trim())
    .filter(Boolean);

  const emails: string[] = [];
  const invalid: string[] = [];
  const seenEmails = new Set<string>();
  const seenInvalid = new Set<string>();

  for (const token of tokens) {
    const normalized = token.toLowerCase();
    if (!EMAIL_REGEX.test(normalized)) {
      if (!seenInvalid.has(normalized)) {
        seenInvalid.add(normalized);
        invalid.push(normalized);
      }
      continue;
    }
    if (seenEmails.has(normalized)) continue;
    seenEmails.add(normalized);
    emails.push(normalized);
  }

  return { emails, invalid };
}

async function memberEmailSet(
  db: PrismaClient,
  leagueId: string,
): Promise<Set<string>> {
  const memberships = await db.leagueMembership.findMany({
    where: { leagueId },
    select: { user: { select: { email: true } } },
  });
  return new Set(memberships.map((membership) => membership.user.email.toLowerCase()));
}

export async function getInviteSummary(db: PrismaClient, leagueId: string) {
  const league = await db.league.findUnique({
    where: { id: leagueId },
    select: { maxTeams: true, _count: { select: { teams: true } } },
  });
  if (!league) return null;

  const [emailInvites, memberEmails] = await Promise.all([
    db.leagueEmailInvite.findMany({
      where: { leagueId, acceptedAt: null },
      include: { invite: { select: { code: true } } },
      orderBy: { createdAt: "asc" },
    }),
    memberEmailSet(db, leagueId),
  ]);

  const pending: PendingEmailInvite[] = emailInvites
    .filter((invite) => !memberEmails.has(invite.email.toLowerCase()))
    .map((invite) => ({
      id: invite.id,
      email: invite.email,
      path: invitePath(invite.invite.code),
      sendCount: invite.sendCount,
      lastSentAt: invite.lastSentAt,
      createdAt: invite.createdAt,
    }));

  return {
    teamCount: league._count.teams,
    maxTeams: league.maxTeams,
    pending,
  };
}

async function findUsersByEmail(db: PrismaClient, emails: string[]) {
  if (emails.length === 0) return [];
  return db.user.findMany({
    where: {
      OR: emails.map((email) => ({
        email: { equals: email, mode: "insensitive" as const },
      })),
    },
    select: {
      email: true,
      name: true,
      emailNotificationsEnabled: true,
    },
  });
}

async function ensureEmailInvite(
  db: PrismaClient,
  {
    leagueId,
    email,
    commissionerId,
    existingRowId,
  }: {
    leagueId: string;
    email: string;
    commissionerId: string;
    existingRowId: string | null;
  },
): Promise<{ emailInviteId: string; code: string } | null> {
  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
    try {
      return await db.$transaction(async (tx) => {
        const invite = await tx.leagueInvite.create({
          data: {
            leagueId,
            code: generateInviteCode(),
            createdById: commissionerId,
            maxUses: 1,
          },
          select: { id: true, code: true },
        });
        const emailInvite = existingRowId
          ? await tx.leagueEmailInvite.update({
              where: { id: existingRowId },
              data: { inviteId: invite.id, acceptedAt: null },
              select: { id: true },
            })
          : await tx.leagueEmailInvite.create({
              data: {
                leagueId,
                email,
                inviteId: invite.id,
                invitedById: commissionerId,
              },
              select: { id: true },
            });
        return { emailInviteId: emailInvite.id, code: invite.code };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const target = error.meta?.target;
        const fields = Array.isArray(target) ? target : target ? [target] : [];
        if (fields.includes("code")) continue;
        if (fields.includes("email")) return null;
      }
      throw error;
    }
  }
  throw new Error("Could not generate a unique invite code");
}

async function deliverInviteEmail(
  db: PrismaClient,
  {
    emailInviteId,
    to,
    recipientName,
    leagueName,
    commissionerName,
    url,
    reminder,
  }: {
    emailInviteId: string;
    to: string;
    recipientName: string | null;
    leagueName: string;
    commissionerName: string | null;
    url: string;
    reminder: boolean;
  },
): Promise<{ sent: true } | { sent: false; reason: InviteEmailSkipReason }> {
  try {
    const sent = await sendLeagueInviteEmail({
      to,
      recipientName,
      leagueName,
      commissionerName,
      url,
      reminder,
    });
    if (!sent) return { sent: false, reason: "email_unavailable" };
  } catch (error) {
    console.error(`Failed to send league invite email to ${to}:`, error);
    return { sent: false, reason: "delivery_failed" };
  }

  try {
    await db.leagueEmailInvite.update({
      where: { id: emailInviteId },
      data: { lastSentAt: new Date(), sendCount: { increment: 1 } },
    });
  } catch (error) {
    console.error(
      `Failed to record league invite send for ${emailInviteId}:`,
      error,
    );
  }
  return { sent: true };
}

export async function sendLeagueEmailInvites(
  db: PrismaClient,
  {
    leagueId,
    commissionerId,
    emails,
    appUrl,
  }: {
    leagueId: string;
    commissionerId: string;
    emails: string[];
    appUrl: string;
  },
): Promise<{ results: InviteEmailResult[] }> {
  const league = await db.league.findUnique({
    where: { id: leagueId },
    select: {
      name: true,
      maxTeams: true,
      _count: { select: { teams: true } },
    },
  });
  if (!league) throw new Error("League not found");
  if (league._count.teams >= league.maxTeams) throw new LeagueFullError();

  const normalized = [
    ...new Set(
      emails.map((email) => email.trim().toLowerCase()).filter(Boolean),
    ),
  ];

  const [commissioner, memberEmails, inviteRows, users] = await Promise.all([
    db.user.findUnique({
      where: { id: commissionerId },
      select: { name: true, email: true },
    }),
    memberEmailSet(db, leagueId),
    db.leagueEmailInvite.findMany({
      where: { leagueId },
      select: { id: true, email: true, acceptedAt: true },
    }),
    findUsersByEmail(db, normalized),
  ]);
  if (commissioner?.email) {
    memberEmails.add(commissioner.email.toLowerCase());
  }
  const inviteByEmail = new Map(
    inviteRows.map((row) => [row.email.toLowerCase(), row]),
  );
  const userByEmail = new Map(
    users.map((user) => [user.email.toLowerCase(), user]),
  );

  const results: InviteEmailResult[] = [];
  for (const email of normalized) {
    if (memberEmails.has(email)) {
      results.push({ email, status: "already_member" });
      continue;
    }

    const existing = inviteByEmail.get(email);
    if (existing && existing.acceptedAt === null) {
      results.push({ email, status: "already_invited" });
      continue;
    }

    const ensured = await ensureEmailInvite(db, {
      leagueId,
      email,
      commissionerId,
      existingRowId: existing?.id ?? null,
    });
    if (!ensured) {
      results.push({ email, status: "already_invited" });
      continue;
    }

    const user = userByEmail.get(email);
    if (user && user.emailNotificationsEnabled === false) {
      results.push({
        email,
        status: "not_sent",
        reason: "notifications_disabled",
      });
      continue;
    }

    const outcome = await deliverInviteEmail(db, {
      emailInviteId: ensured.emailInviteId,
      to: email,
      recipientName: user?.name ?? null,
      leagueName: league.name,
      commissionerName: commissioner?.name ?? null,
      url: new URL(invitePath(ensured.code), appUrl).toString(),
      reminder: false,
    });
    results.push(
      outcome.sent
        ? { email, status: "sent" }
        : { email, status: "not_sent", reason: outcome.reason },
    );
  }

  return { results };
}

export async function remindPendingInvites(
  db: PrismaClient,
  {
    leagueId,
    appUrl,
    inviteIds,
    now = new Date(),
  }: {
    leagueId: string;
    appUrl: string;
    inviteIds?: string[];
    now?: Date;
  },
): Promise<{ results: RemindInviteResult[] }> {
  const league = await db.league.findUnique({
    where: { id: leagueId },
    select: {
      name: true,
      maxTeams: true,
      _count: { select: { teams: true } },
    },
  });
  if (!league) throw new Error("League not found");
  if (league._count.teams >= league.maxTeams) throw new LeagueFullError();

  const [emailInvites, memberEmails] = await Promise.all([
    db.leagueEmailInvite.findMany({
      where: { leagueId, acceptedAt: null },
      include: { invite: { select: { code: true } } },
      orderBy: { createdAt: "asc" },
    }),
    memberEmailSet(db, leagueId),
  ]);

  const idFilter = inviteIds?.length ? new Set(inviteIds) : null;
  const targets = emailInvites.filter(
    (invite) =>
      !memberEmails.has(invite.email.toLowerCase()) &&
      (!idFilter || idFilter.has(invite.id)),
  );
  const users = await findUsersByEmail(
    db,
    targets.map((invite) => invite.email),
  );
  const userByEmail = new Map(
    users.map((user) => [user.email.toLowerCase(), user]),
  );

  const results: RemindInviteResult[] = [];
  for (const target of targets) {
    if (
      target.lastSentAt &&
      now.getTime() - target.lastSentAt.getTime() < REMINDER_COOLDOWN_MS
    ) {
      results.push({ id: target.id, email: target.email, status: "cooldown" });
      continue;
    }

    const user = userByEmail.get(target.email.toLowerCase());
    if (user && user.emailNotificationsEnabled === false) {
      results.push({
        id: target.id,
        email: target.email,
        status: "not_sent",
        reason: "notifications_disabled",
      });
      continue;
    }

    const outcome = await deliverInviteEmail(db, {
      emailInviteId: target.id,
      to: target.email,
      recipientName: user?.name ?? null,
      leagueName: league.name,
      commissionerName: null,
      url: new URL(invitePath(target.invite.code), appUrl).toString(),
      reminder: true,
    });
    results.push(
      outcome.sent
        ? { id: target.id, email: target.email, status: "sent" }
        : {
            id: target.id,
            email: target.email,
            status: "not_sent",
            reason: outcome.reason,
          },
    );
  }

  return { results };
}
