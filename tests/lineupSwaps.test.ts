import { describe, expect, it } from "vitest";
import { buildLineupRows, lineupSwapCandidates, swapLineupAssignments, type SwappablePlayer } from "@/lib/lineup/swaps";

const settings = { qbSlots: 1, rbSlots: 2, wrSlots: 2, teSlots: 1, flexSlots: 1, stSlots: 1, defSlots: 1, benchSize: 5, irSlots: 1 };
const player = (id: string, position: string, slot: SwappablePlayer["slot"], locked = false): SwappablePlayer => ({ externalPlayerId: id, position, slot, locked });
const roster = [
  player("rb-start", "RB", "RB"), player("wr-start", "WR", "WR"), player("te-flex", "TE", "FLEX"),
  player("rb-bench", "RB", "BENCH"), player("wr-bench", "WR", "BENCH"), player("te-bench", "TE", "BENCH"),
  player("qb-bench", "QB", "BENCH"), player("locked-rb", "RB", "BENCH", true), player("ir-rb", "RB", "IR"),
];
const irIds = new Set(["ir-rb"]);
const target = (slot: SwappablePlayer["slot"], id?: string) => buildLineupRows(roster, settings).find((row) => row.slot === slot && (id ? row.player?.externalPlayerId === id : !row.player))!;

describe("weekly lineup swap choices", () => {
  it("renders two RB and WR seats, including empty seats, and honors custom league sizes", () => {
    const rows = buildLineupRows(roster, settings);
    expect(rows.filter((row) => row.slot === "RB").map((row) => row.label)).toEqual(["RB 1", "RB 2"]);
    expect(rows.filter((row) => row.slot === "WR").map((row) => row.player?.externalPlayerId ?? null)).toEqual(["wr-start", null]);
    expect(buildLineupRows([], { ...settings, rbSlots: 1, wrSlots: 0 }).filter((row) => ["RB", "WR"].includes(row.slot)).map((row) => row.label)).toEqual(["RB"]);
  });

  it("only offers eligible, unlocked players and respects IR roster restrictions", () => {
    expect(lineupSwapCandidates(roster, target("RB", "rb-start"), irIds).map((row) => row.externalPlayerId)).toEqual(["rb-bench"]);
    expect(lineupSwapCandidates(roster, target("BENCH", "locked-rb"), irIds)).toEqual([]);
    expect(lineupSwapCandidates(roster, target("IR", "ir-rb"), irIds)).toEqual([]);
  });

  it("offers RB, WR and TE for FLEX, but excludes starters whose vacated slot cannot take the outgoing player", () => {
    expect(lineupSwapCandidates(roster, target("FLEX", "te-flex"), irIds).map((row) => row.externalPlayerId)).toEqual(["rb-bench", "wr-bench", "te-bench"]);
    expect(lineupSwapCandidates(roster, target("RB"), irIds).map((row) => row.externalPlayerId)).toEqual(["rb-bench"]);
  });

  it("swaps both assignments atomically without mutating players or losing unrelated assignments", () => {
    const before = structuredClone(roster);
    const assignments = swapLineupAssignments(roster, target("FLEX", "te-flex"), "wr-bench", irIds)!;
    expect(assignments).toHaveLength(roster.length);
    expect(new Set(assignments.map((row) => row.externalPlayerId)).size).toBe(roster.length);
    expect(assignments.find((row) => row.externalPlayerId === "wr-bench")?.slot).toBe("FLEX");
    expect(assignments.find((row) => row.externalPlayerId === "te-flex")?.slot).toBe("BENCH");
    expect(assignments.find((row) => row.externalPlayerId === "rb-start")?.slot).toBe("RB");
    expect(roster).toEqual(before);
  });

  it("fills an empty slot and rejects stale, locked or ineligible choices", () => {
    expect(swapLineupAssignments(roster, target("RB"), "rb-bench", irIds)?.find((row) => row.externalPlayerId === "rb-bench")?.slot).toBe("RB");
    for (const id of ["unknown", "locked-rb", "wr-bench", "ir-rb"]) {
      expect(swapLineupAssignments(roster, target("RB"), id, irIds)).toBeNull();
    }
  });
});
