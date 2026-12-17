import type { LineupSlot } from "@prisma/client";
import {
  isEligibleForLineupSlot,
  lineupSlotLimits,
  lineupSlotOrder,
  type LineupAssignment,
  type LineupSettings,
} from "./logic";

export interface SwappablePlayer {
  externalPlayerId: string;
  position: string;
  slot: LineupSlot;
  locked: boolean;
}

export interface LineupRow<T extends SwappablePlayer> {
  key: string;
  label: string;
  slot: LineupSlot;
  player: T | null;
}

/** Include empty seats, not just one container per position. */
export function buildLineupRows<T extends SwappablePlayer>(players: T[], settings: LineupSettings): LineupRow<T>[] {
  return lineupSlotOrder.flatMap((slot) => {
    const occupants = players.filter((player) => player.slot === slot);
    const count = Math.max(settings[lineupSlotLimits[slot]], occupants.length);
    return Array.from({ length: count }, (_, index) => ({
      key: `${slot}-${index}`,
      label: count > 1 ? `${slot} ${index + 1}` : slot,
      slot,
      player: occupants[index] ?? null,
    }));
  });
}

/** A swap must be legal in both directions, not just for the incoming player. */
export function lineupSwapCandidates<T extends SwappablePlayer>(
  players: T[],
  target: LineupRow<T>,
  irPlayerIds: ReadonlySet<string>,
): T[] {
  if (target.player?.locked || (target.player && irPlayerIds.has(target.player.externalPlayerId))) return [];
  return players.filter((candidate) =>
    !candidate.locked &&
    candidate.slot !== target.slot &&
    candidate.externalPlayerId !== target.player?.externalPlayerId &&
    (!irPlayerIds.has(candidate.externalPlayerId) || target.slot === "IR") &&
    isEligibleForLineupSlot(candidate.position, target.slot) &&
    (!target.player || isEligibleForLineupSlot(target.player.position, candidate.slot)),
  );
}

/** Submit both halves together using the existing complete-lineup API. */
export function swapLineupAssignments<T extends SwappablePlayer>(
  players: T[],
  target: LineupRow<T>,
  candidateId: string,
  irPlayerIds: ReadonlySet<string>,
): LineupAssignment[] | null {
  const candidate = lineupSwapCandidates(players, target, irPlayerIds)
    .find((player) => player.externalPlayerId === candidateId);
  if (!candidate) return null;
  return players.map((player) => ({
    externalPlayerId: player.externalPlayerId,
    slot: player.externalPlayerId === candidateId ? target.slot
      : player.externalPlayerId === target.player?.externalPlayerId ? candidate.slot
      : player.slot,
  }));
}
