import prisma from "@/lib/prisma";
import { resolveDraftOrder } from "@/lib/draft/order";

type InboxAlert = {
  key: string;
  title: string;
  detail?: string;
  href: string;
  leagueName: string;
  deadline?: Date;
};

const DAY = 24 * 60 * 60 * 1000;

export async function getInboxAlerts(userId: string, now = new Date()): Promise<InboxAlert[]> {
  const due = new Date(now.getTime() + 2 * DAY);
  const deadlineWindow = { gt: now, lte: due };
  const teams = await prisma.team.findMany({
    where: { userId, league: { isActive: true, memberships: { some: { userId } } } },
    select: {
      id: true, leagueId: true,
      league: { select: { name: true, season: true } },
      roster: { select: { externalPlayerId: true } },
    },
  });
  if (!teams.length) return [];
  const teamIds = teams.map(({ id }) => id);
  const leagueIds = teams.map(({ leagueId }) => leagueId);
  const leagueScope = teams.map(({ leagueId, league }) => ({ leagueId, season: league.season }));
  const [trades, waivers, drafts, matchups, games, players] = await Promise.all([
    prisma.trade.findMany({
      where: { leagueId: { in: leagueIds }, receivingTeamId: { in: teamIds }, status: "PENDING", expiresAt: { gt: now } },
      select: { id: true, leagueId: true, expiresAt: true, proposingTeam: { select: { name: true } } },
    }),
    prisma.waiverClaim.findMany({
      where: {
        leagueId: { in: leagueIds }, teamId: { in: teamIds },
        status: { in: ["APPROVED", "FAILED"] }, processedAt: { gte: new Date(now.getTime() - 30 * DAY) },
      },
      select: { id: true, leagueId: true, status: true, externalPlayerId: true, failureReason: true },
      orderBy: { processedAt: "desc" },
    }),
    prisma.draft.findMany({
      where: { leagueId: { in: leagueIds }, OR: [
        { status: "SCHEDULED", scheduledAt: deadlineWindow },
        { status: "IN_PROGRESS", pickDeadline: deadlineWindow },
      ] },
      select: {
        id: true, leagueId: true, scheduledAt: true, status: true, draftType: true,
        pickDeadline: true, currentPick: true, draftOrder: { select: { teamId: true, position: true } },
      },
    }),
    prisma.matchup.findMany({
      where: {
        isComplete: false,
        AND: [{ OR: leagueScope }, { OR: [{ homeTeamId: { in: teamIds } }, { awayTeamId: { in: teamIds } }] }],
      },
      select: { leagueId: true, week: true, season: true },
    }),
    prisma.game.findMany({
      where: { season: { in: teams.map(({ league }) => league.season) }, kickoff: deadlineWindow, status: "SCHEDULED" },
      orderBy: { kickoff: "asc" },
      select: { season: true, week: true, kickoff: true, homeTeam: true, awayTeam: true },
    }),
    prisma.player.findMany({
      where: { externalPlayerId: { in: teams.flatMap(({ roster }) => roster.map(({ externalPlayerId }) => externalPlayerId)) } },
      select: { nflTeam: true, externalPlayerId: true },
    }),
  ]);
  const waiverPlayers = await prisma.player.findMany({
    where: { externalPlayerId: { in: waivers.map(({ externalPlayerId }) => externalPlayerId) } },
    select: { fullName: true, externalPlayerId: true },
  });
  const teamByLeague = new Map(teams.map((team) => [team.leagueId, team]));
  const nflTeamByPlayer = new Map(players.map((player) => [player.externalPlayerId, player.nflTeam]));
  const waiverNames = new Map(waiverPlayers.map((player) => [player.externalPlayerId, player.fullName]));
  const alerts = new Map<string, InboxAlert>();
  const add = (leagueId: string, alert: Omit<InboxAlert, "leagueName">) => {
    const team = teamByLeague.get(leagueId);
    if (team) alerts.set(alert.key, { ...alert, leagueName: team.league.name });
  };

  for (const trade of trades) {
    add(trade.leagueId, {
      key: `trade:${trade.id}`, title: "Trade offer awaiting your response",
      detail: `From ${trade.proposingTeam.name}`, deadline: trade.expiresAt,
      href: `/leagues/${trade.leagueId}/trades#${trade.id}`,
    });
  }
  for (const waiver of waivers) {
    add(waiver.leagueId, {
      key: `waiver:${waiver.id}`, title: waiver.status === "APPROVED" ? "Waiver claim approved" : "Waiver claim unsuccessful",
      detail: [waiverNames.get(waiver.externalPlayerId) ?? waiver.externalPlayerId, waiver.failureReason].filter(Boolean).join(" · "),
      href: `/leagues/${waiver.leagueId}/waivers`,
    });
  }
  for (const draft of drafts) {
    const href = `/leagues/${draft.leagueId}/draft`;
    if (draft.status === "SCHEDULED" && draft.scheduledAt) {
      add(draft.leagueId, {
        key: `draft:${draft.id}:${draft.scheduledAt.toISOString()}`, title: "Draft starts soon",
        deadline: draft.scheduledAt, href,
      });
    } else if (draft.pickDeadline && draft.draftOrder.length) {
      const { orderPosition } = resolveDraftOrder(draft.currentPick, draft.draftOrder.length, draft.draftType);
      const onClock = draft.draftOrder.find((entry) => entry.position === orderPosition);
      if (onClock?.teamId === teamByLeague.get(draft.leagueId)?.id) {
        add(draft.leagueId, {
          key: `draft-pick:${draft.id}:${draft.currentPick}`, title: "You’re on the draft clock",
          deadline: draft.pickDeadline, href,
        });
      }
    }
  }
  for (const matchup of matchups) {
    const team = teamByLeague.get(matchup.leagueId);
    if (!team) continue;
    const nflTeams = new Set(team.roster.map((player) => nflTeamByPlayer.get(player.externalPlayerId)).filter(Boolean));
    const game = games.find((game) => game.season === matchup.season && game.week === matchup.week &&
      (nflTeams.size === 0 || nflTeams.has(game.homeTeam) || nflTeams.has(game.awayTeam)));
    if (!game) continue;
    add(matchup.leagueId, {
      key: `lineup:${team.id}:${game.season}:${game.week}`, title: `Week ${game.week} lineup reminder`,
      detail: "Players lock at their individual NFL kickoffs.", deadline: game.kickoff,
      href: `/leagues/${matchup.leagueId}/teams/${team.id}`,
    });
  }
  const dismissed = await prisma.inboxDismissal.findMany({
    where: { userId, alertKey: { in: [...alerts.keys()] } }, select: { alertKey: true },
  });
  for (const row of dismissed) alerts.delete(row.alertKey);
  return [...alerts.values()].sort((a, b) => (a.deadline?.getTime() ?? Infinity) - (b.deadline?.getTime() ?? Infinity));
}
