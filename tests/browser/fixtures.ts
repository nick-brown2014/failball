import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { releaseGateEnv } from "./env";

export const season = 2090;
export const leagueName = "Redraft Release Gate Fantasy Football League";
export const league = "/leagues/f5-league";
export const password = "ReleaseGate123!";
export const commissioner = "commissioner@example.test";
export const manager = "manager@example.test";
export const ownerName = "Commissioner With A Long Display Name";
export const ownTeam = `${league}/teams/f5-home`;
export const opponent = "The Long Visiting Team Name";
export const prisma = new PrismaClient({ datasourceUrl: releaseGateEnv().DATABASE_URL });

export async function seed(mode: "join" | "lineup" | "claim" | "score") {
  const hash = await bcrypt.hash(password, 4);
  const users = [
    { id: "f5-owner", name: ownerName, email: commissioner, password: hash, emailNotificationsEnabled: false },
    { id: "f5-manager", name: "Visiting Manager", email: manager, password: hash, emailNotificationsEnabled: false },
  ];
  await prisma.$transaction(async (tx) => {
    await tx.trade.deleteMany({ where: { leagueId: "f5-league" } });
    await tx.league.deleteMany({ where: { id: "f5-league" } });
    await tx.game.deleteMany({ where: { season } });
    await tx.playerWeekStats.deleteMany({ where: { season } });
    await tx.syncHealth.deleteMany({ where: { key: { not: "players" } } });
    await tx.user.createMany({ data: users, skipDuplicates: true });
    await tx.league.create({
      data: {
        id: "f5-league", name: leagueName, season, maxTeams: 4, createdById: "f5-owner",
        settings: { create: {} },
        invites: { create: { code: "F5DRAFT1", createdById: "f5-owner" } },
        memberships: { create: [
          { userId: "f5-owner", role: "COMMISSIONER" },
          ...(mode === "join" ? [] : [{ userId: "f5-manager" }]),
        ] },
        teams: { create: [
          { id: "f5-home", name: "Alpha Home Team", userId: "f5-owner" },
          ...(mode === "join" ? [] : [{ id: "f5-away", name: opponent, userId: "f5-manager" }]),
        ] },
      },
    });
    if (mode !== "join") {
      await tx.rosterSlot.createMany({ data: [
        { teamId: "f5-home", externalPlayerId: "101", position: "QB", acquiredVia: "DRAFT",
          slotType: mode === "lineup" ? "BENCH" : "STARTER" },
        { teamId: "f5-away", externalPlayerId: "102", position: "QB", acquiredVia: "DRAFT" },
      ] });
      await tx.matchup.create({ data: {
        id: "f5-matchup", leagueId: "f5-league", season, week: 1,
        homeTeamId: "f5-home", awayTeamId: "f5-away",
      } });
      if (mode === "claim") {
        await tx.transaction.create({ data: {
          id: "f5-claim-drop", leagueId: "f5-league", teamId: "f5-away", type: "DROP",
          externalPlayerId: "103", action: "Dropped player", season, week: 1,
        } });
      }
      if (mode === "lineup") {
        await tx.lineupSnapshot.create({ data: {
          teamId: "f5-home", externalPlayerId: "101", position: "QB", slot: "BENCH", season, week: 1,
        } });
      }
    }
  });
}
