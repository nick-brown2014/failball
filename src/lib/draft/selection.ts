import type { Player, Position, RosterSlot, SlotType } from "@prisma/client";

export const DRAFT_POSITION_ORDER: Position[] = [
  "QB",
  "RB",
  "WR",
  "TE",
  "ST",
  "DEF",
];

const FLEX_POSITIONS: Position[] = ["RB", "WR", "TE"];

const STARTER_FIELDS: Record<Position, keyof DraftSettings> = {
  QB: "qbSlots",
  RB: "rbSlots",
  WR: "wrSlots",
  TE: "teSlots",
  ST: "stSlots",
  DEF: "defSlots",
  FLEX: "flexSlots",
};

export type DraftSettings = {
  rosterSize: number;
  qbSlots: number;
  rbSlots: number;
  wrSlots: number;
  teSlots: number;
  stSlots: number;
  defSlots: number;
  flexSlots: number;
};

export function compareDraftPlayers(
  left: Pick<Player, "fullName" | "position" | "externalPlayerId">,
  right: Pick<Player, "fullName" | "position" | "externalPlayerId">,
) {
  const leftPosition = left.position
    ? DRAFT_POSITION_ORDER.indexOf(left.position)
    : DRAFT_POSITION_ORDER.length;
  const rightPosition = right.position
    ? DRAFT_POSITION_ORDER.indexOf(right.position)
    : DRAFT_POSITION_ORDER.length;
  return (
    leftPosition - rightPosition ||
    left.fullName.localeCompare(right.fullName) ||
    left.externalPlayerId.localeCompare(right.externalPlayerId)
  );
}

export function chooseRosterSlot(
  position: Position,
  settings: DraftSettings,
  roster: Array<Pick<RosterSlot, "position" | "slotType">>,
): SlotType {
  const starterCount = roster.filter(
    (slot) => slot.slotType === "STARTER" && slot.position === position,
  ).length;
  const starterLimit = settings[STARTER_FIELDS[position]];
  if (starterCount < starterLimit) {
    return "STARTER";
  }

  if (FLEX_POSITIONS.includes(position)) {
    const flexUsed = FLEX_POSITIONS.reduce((count, candidate) => {
      const starters = roster.filter(
        (slot) => slot.slotType === "STARTER" && slot.position === candidate,
      ).length;
      return count + Math.max(0, starters - settings[STARTER_FIELDS[candidate]]);
    }, 0);
    if (flexUsed < settings.flexSlots) {
      return "STARTER";
    }
  }

  return "BENCH";
}

function starterNeed(
  position: Position,
  settings: DraftSettings,
  roster: Array<{ position: Position; slotType: SlotType }>,
) {
  const starters = roster.filter(
    (slot) => slot.slotType === "STARTER" && slot.position === position,
  ).length;
  return starters < settings[STARTER_FIELDS[position]];
}

export function isDraftPosition(position: Position | null): position is Position {
  return position !== null && DRAFT_POSITION_ORDER.includes(position);
}

type DraftCandidate = Pick<Player, "externalPlayerId" | "fullName" | "position">;

export function chooseAutopick<T extends DraftCandidate>(
  players: T[],
  roster: Array<{ position: Position; slotType: SlotType }>,
  settings: DraftSettings,
  queue: string[] = [],
  rankings: string[] = [],
) {
  if (roster.length >= settings.rosterSize) return undefined;
  const available = players.filter((player) => isDraftPosition(player.position));
  const byId = new Map(
    available.map((player) => [player.externalPlayerId, player]),
  );
  for (const id of [...queue, ...rankings]) {
    const player = byId.get(id);
    if (player) return player;
  }
  available.sort(compareDraftPlayers);
  const positionPick = (predicate: (position: Position) => boolean) =>
    available.find((player) => player.position && predicate(player.position));

  for (const position of DRAFT_POSITION_ORDER) {
    const player = positionPick(
      (candidate) =>
        candidate === position && starterNeed(position, settings, roster),
    );
    if (player) return player;
  }

  const flexPlayer = positionPick(
    (candidate) =>
      FLEX_POSITIONS.includes(candidate) &&
      chooseRosterSlot(candidate, settings, roster) === "STARTER",
  );
  if (flexPlayer) return flexPlayer;

  return available[0];
}
