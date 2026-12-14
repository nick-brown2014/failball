import type { Prisma } from "@prisma/client";

export function invitePath(code: string) {
  return `/leagues/join?${new URLSearchParams({ code })}`;
}

export const inviteErrors = {
  INVITE_NOT_FOUND: { error: "Invite code not found", status: 404 },
  INVITE_EXPIRED: { error: "This invite has expired", status: 400 },
  INVITE_EXHAUSTED: { error: "This invite has reached its maximum uses", status: 409 },
  LEAGUE_FULL: { error: "This league is full", status: 409 },
  ALREADY_MEMBER: { error: "You are already a member of this league", status: 409 },
};

export async function resolveInvite(db: Prisma.TransactionClient, code: string, userId: string) {
  const invite = await db.leagueInvite.findUnique({
    where: { code: code.trim().toUpperCase() },
    include: {
      league: {
        select: {
          id: true, name: true, season: true, maxTeams: true, isActive: true, isPublic: true,
          _count: { select: { teams: true } },
          memberships: { where: { userId }, select: { id: true } },
        },
      },
    },
  });
  if (!invite) return { state: "INVITE_NOT_FOUND" } as const;

  const { _count, memberships, ...league } = invite.league;
  if (memberships.length) return { state: "ALREADY_MEMBER", league } as const;
  if (invite.expiresAt && invite.expiresAt <= new Date()) return { state: "INVITE_EXPIRED" } as const;
  if (invite.maxUses !== null && invite.usedCount >= invite.maxUses) return { state: "INVITE_EXHAUSTED" } as const;
  if (_count.teams >= league.maxTeams) return { state: "LEAGUE_FULL" } as const;
  return { state: "READY", inviteId: invite.id, league } as const;
}
