import {
  AcquisitionType,
  DraftStatus,
  Position,
  SlotType,
  TransactionStatus,
  TransactionType,
  type Player,
  type Prisma,
  type RosterSlot,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { getProjectedScores } from "@/lib/projections/service";
import { resolveDraftOrder } from "./order";
import {
  chooseAutopick,
  chooseRosterSlot,
  compareDraftPlayers,
  DRAFT_POSITION_ORDER,
  isDraftPosition,
  type DraftSettings,
} from "./selection";

export {
  chooseAutopick,
  chooseRosterSlot,
  compareDraftPlayers,
  DRAFT_POSITION_ORDER,
  type DraftSettings,
};

export interface DraftPickResult {
  leagueId: string;
  draftId: string;
  pick: {
    pickNumber: number;
    round: number;
    teamId: string;
    externalPlayerId: string;
    player: Pick<Player, "fullName" | "position" | "nflTeam">;
  };
  status: DraftStatus;
  currentRound: number;
  currentPick: number;
  pickDeadline: Date | null;
  autopick: boolean;
}

export async function lockDraft(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "drafts" WHERE "id" = ${id} FOR UPDATE`;
}

const draftPlayerSelect = {
  externalPlayerId: true,
  fullName: true,
  position: true,
  nflTeam: true,
  active: true,
} as const;

type ManualPick = {
  draftId: string;
  externalPlayerId: string;
  expectedPick: number;
  teamId: string;
};

export async function makeDraftPick({ draftId, ...pick }: ManualPick): Promise<DraftPickResult> {
  const result = await commitDraftPick(draftId, { manual: pick });
  if (!result) throw new DraftServiceError("Draft is not in progress", "DRAFT_NOT_IN_PROGRESS");
  return result;
}

async function commitDraftPick(
  draftId: string,
  attempt: {
    manual?: Omit<ManualPick, "draftId">;
    rankings?: (tx: Prisma.TransactionClient, league: { id: string; season: number; settings: DraftSettings }) => Promise<string[]>;
  },
): Promise<DraftPickResult | null> {
  return prisma.$transaction(async (tx) => {
    await lockDraft(tx, draftId);
    const now = new Date();
    const { manual } = attempt;
    const autopick = !manual;
    const draft = await tx.draft.findUnique({
      where: { id: draftId },
      include: {
        league: { include: { settings: true } },
        draftOrder: { orderBy: { position: "asc" } },
      },
    });
    if (!draft || draft.status !== DraftStatus.IN_PROGRESS) {
      return null;
    }
    if (manual && draft.currentPick !== manual.expectedPick) {
      throw new DraftServiceError("The draft clock has moved", "STALE_PICK");
    }

    const settings = draft.league.settings;
    if (!draft.draftOrder.length || !settings) {
      if (autopick) return null;
      throw new DraftServiceError("Draft order is incomplete", "INVALID_DRAFT_ORDER");
    }
    const resolution = resolveDraftOrder(
      draft.currentPick,
      draft.draftOrder.length,
      draft.draftType,
    );
    const order = draft.draftOrder.find(
      (entry) => entry.position === resolution.orderPosition,
    );
    if (!order) {
      if (autopick) return null;
      throw new DraftServiceError("Draft order is incomplete", "INVALID_DRAFT_ORDER");
    }

    const expired = draft.pickDeadline && draft.pickDeadline <= now;
    if (manual) {
      if (order.teamId !== manual.teamId) {
        throw new DraftServiceError("It is not your turn", "NOT_ON_CLOCK");
      }
      if (expired) {
        throw new DraftServiceError("The draft clock has expired", "STALE_PICK");
      }
    } else if (!expired && !order.autopickEnabled) {
      return null;
    }

    const [rosters, picks] = await Promise.all([
      tx.rosterSlot.findMany({
        where: { team: { leagueId: draft.leagueId } },
        select: { teamId: true, externalPlayerId: true, position: true, slotType: true },
      }),
      tx.draftPick.findMany({ where: { draftId }, select: { externalPlayerId: true } }),
    ]);
    const roster = rosters.filter((slot) => slot.teamId === order.teamId);
    if (roster.length >= settings.rosterSize) {
      if (autopick) return null;
      throw new DraftServiceError("That roster is full", "ROSTER_FULL");
    }

    const unavailableIds = new Set([...picks, ...rosters].map((entry) => entry.externalPlayerId));
    let player;
    if (manual) {
      if (unavailableIds.has(manual.externalPlayerId)) {
        throw new DraftServiceError("Player is no longer available", "PLAYER_ALREADY_DRAFTED");
      }
      player = await tx.player.findUnique({
        where: { externalPlayerId: manual.externalPlayerId },
        select: draftPlayerSelect,
      });
    } else {
      const [queue, available] = await Promise.all([
        tx.draftQueueEntry.findMany({ where: { draftId, teamId: order.teamId }, orderBy: { position: "asc" } }),
        tx.player.findMany({
          where: { active: true, position: { in: DRAFT_POSITION_ORDER }, externalPlayerId: { notIn: [...unavailableIds] } },
          select: draftPlayerSelect,
        }),
      ]);
      const queuedIds = queue.map((entry) => entry.externalPlayerId);
      player = chooseAutopick(available, roster, settings, queuedIds);
      if (player && !queuedIds.includes(player.externalPlayerId)) {
        const rankings = await attempt.rankings?.(tx, { ...draft.league, settings });
        player = chooseAutopick(available, roster, settings, queuedIds, rankings);
      }
    }
    if (!player || !isDraftPosition(player.position) || !player.active) {
      if (autopick) return null;
      throw new DraftServiceError("Player is not draftable", "PLAYER_NOT_DRAFTABLE");
    }
    const { externalPlayerId } = player;
    const slotType = chooseRosterSlot(player.position, settings, roster);
    const totalPicks = draft.draftOrder.length * draft.totalRounds;
    const isLastPick = draft.currentPick >= totalPicks;
    const next = isLastPick
      ? null
      : resolveDraftOrder(
          draft.currentPick + 1,
          draft.draftOrder.length,
          draft.draftType,
        );
    const deadline = isLastPick ? null : new Date(
      (autopick && expired ? draft.pickDeadline!.getTime() : now.getTime()) +
      draft.secondsPerPick * 1000,
    );

    await tx.draft.update({
      where: { id: draftId },
      data: {
        status: isLastPick ? DraftStatus.COMPLETED : DraftStatus.IN_PROGRESS,
        currentPick: isLastPick ? draft.currentPick : draft.currentPick + 1,
        currentRound: isLastPick ? resolution.round : next!.round,
        pickDeadline: deadline,
        completedAt: isLastPick ? now : null,
      },
    });
    await tx.draftPick.create({
      data: {
        draftId,
        teamId: order.teamId,
        round: resolution.round,
        pickNumber: draft.currentPick,
        externalPlayerId,
        isAutopick: autopick,
      },
    });
    await tx.rosterSlot.create({
      data: {
        teamId: order.teamId,
        externalPlayerId,
        position: player.position,
        slotType,
        acquiredVia: AcquisitionType.DRAFT,
      },
    });
    await tx.draftQueueEntry.deleteMany({ where: { draftId, externalPlayerId } });
    await tx.transaction.create({
      data: {
        leagueId: draft.leagueId,
        teamId: order.teamId,
        type: TransactionType.DRAFT,
        status: TransactionStatus.COMPLETED,
        externalPlayerId,
        action: `${autopick ? "Auto-drafted" : "Drafted"} ${player.fullName} at pick ${draft.currentPick}`,
        week: 0,
        season: draft.league.season,
      },
    });

    return {
      leagueId: draft.leagueId,
      draftId,
      pick: {
        pickNumber: draft.currentPick,
        round: resolution.round,
        teamId: order.teamId,
        externalPlayerId,
        player: {
          fullName: player.fullName,
          position: player.position,
          nflTeam: player.nflTeam,
        },
      },
      status: isLastPick ? DraftStatus.COMPLETED : DraftStatus.IN_PROGRESS,
      currentRound: isLastPick ? resolution.round : next!.round,
      currentPick: isLastPick ? draft.currentPick : draft.currentPick + 1,
      pickDeadline: deadline,
      autopick,
    };
  }, { timeout: 15_000 });
}

export class DraftServiceError extends Error {
  constructor(
    message: string,
    public readonly code: string,
  ) {
    super(message);
    this.name = "DraftServiceError";
  }
}

const MAX_AUTOPICKS_PER_SETTLEMENT = 25;
export async function settleExpiredDraftPicks(draftId: string) {
  const results: DraftPickResult[] = [];
  let ranks: string[] | undefined;
  const rankings: NonNullable<Parameters<typeof commitDraftPick>[1]["rankings"]> =
    async (tx, { id, season, settings }) => {
      ranks ??= (await getProjectedScores({ leagueId: id, season, leagueSettings: settings, prismaClient: tx }))
        .filter((player) => player.totalPoints !== null)
        .map((player) => player.externalPlayerId);
      return ranks;
    };

  for (let attempt = 0; attempt < MAX_AUTOPICKS_PER_SETTLEMENT; attempt += 1) {
    const result = await commitDraftPick(draftId, { rankings });
    if (!result) break;
    results.push(result);
    if (result.status === DraftStatus.COMPLETED) break;
  }
  return results;
}
