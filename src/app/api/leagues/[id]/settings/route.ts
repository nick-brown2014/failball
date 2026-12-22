import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";

interface ValidationError {
  field: string;
  message: string;
}

class LeagueTooSmallError extends Error {
  constructor(public readonly teamCount: number) {
    super("League needs more teams");
    this.name = "LeagueTooSmallError";
  }
}

const integerFields = [
  "maxTeams",
  "rosterSize",
  "benchSize",
  "qbSlots",
  "rbSlots",
  "wrSlots",
  "teSlots",
  "flexSlots",
  "stSlots",
  "defSlots",
  "irSlots",
  "regularSeasonWeeks",
  "playoffTeams",
  "playoffStartWeek",
  "championshipWeeks",
  "tradeDeadlineWeek",
  "waiverProcessDay",
] as const;

const integerRanges: Record<
  (typeof integerFields)[number],
  { min: number; max: number }
> = {
  maxTeams: { min: 4, max: 20 },
  rosterSize: { min: 1, max: 100 },
  benchSize: { min: 0, max: 50 },
  qbSlots: { min: 0, max: 20 },
  rbSlots: { min: 0, max: 20 },
  wrSlots: { min: 0, max: 20 },
  teSlots: { min: 0, max: 20 },
  flexSlots: { min: 0, max: 20 },
  stSlots: { min: 0, max: 20 },
  defSlots: { min: 0, max: 20 },
  irSlots: { min: 0, max: 20 },
  regularSeasonWeeks: { min: 1, max: 40 },
  playoffTeams: { min: 2, max: 8 },
  playoffStartWeek: { min: 1, max: 40 },
  championshipWeeks: { min: 1, max: 2 },
  tradeDeadlineWeek: { min: 0, max: 40 },
  waiverProcessDay: { min: 0, max: 6 },
};

const decimalFields = [
  "qbIncompletion",
  "qbInterception",
  "qbSack",
  "qbScramble",
  "qbFumble",
  "qbTouchdown",
  "rbNegativeRun",
  "rbNeutralRun",
  "rbSuccessfulRun",
  "rbExplosiveRun",
  "rbFumble",
  "rbTouchdown",
  "pcIncompleteTarget",
  "pcDrop",
  "pcRouteNotTargeted",
  "pcNegativeCatch",
  "pcNeutralCatch",
  "pcSuccessfulCatch",
  "pcExplosiveCatch",
  "pcFumble",
  "pcTouchdown",
  "defTouchdownAllowed",
  "defFieldGoalAllowed",
  "defYardsAllowed0to100",
  "defYardsAllowed100to200",
  "defYardsAllowed200to300",
  "defYardsAllowed300to400",
  "defYardsAllowed400to500",
  "defYardsAllowed500plus",
  "defSack",
  "defSafety",
  "defInterception",
  "defFumbleRecovery",
  "defPickSix",
  "defFumbleReturnTd",
  "stMissedExtraPoint",
  "stMissedFieldGoal",
  "stMadeFieldGoalUnder50",
  "stMadeFieldGoalOver50",
  "stKickoffReturnTd",
  "stKickoffMuffed",
  "stKickoffStuffed",
  "stPuntReturnTd",
  "stPuntMuffed",
  "stPuntStuffed",
  "stPuntTouchback",
  "stPuntBlocked",
  "stOnsideKickFail",
  "stPenaltyExtendDrive",
] as const;

const booleanFields = [
  "playoffReseed",
  "playoffConsolation",
] as const;

const acceptedFields = new Set<string>([
  ...integerFields,
  ...decimalFields,
  ...booleanFields,
  "waiverType",
  "divisionWinnersTopSeeds",
]);

function validateSettings(body: Record<string, unknown>) {
  const errors: ValidationError[] = [];
  const data: Record<string, unknown> = {};

  for (const key of Object.keys(body)) {
    if (!acceptedFields.has(key)) {
      errors.push({ field: key, message: "This setting is not supported" });
    }
  }

  for (const field of integerFields) {
    if (!(field in body)) continue;
    const value = body[field];
    const range = integerRanges[field];
    if (
      !Number.isInteger(value) ||
      (value as number) < range.min ||
      (value as number) > range.max
    ) {
      errors.push({
        field,
        message: `Must be an integer between ${range.min} and ${range.max}`,
      });
    } else {
      data[field] = value;
    }
  }

  for (const field of booleanFields) {
    if (!(field in body)) continue;
    const value = body[field];
    if (typeof value !== "boolean") {
      errors.push({ field, message: "Must be a boolean" });
    } else {
      data[field] = value;
    }
  }

  if ("waiverType" in body) {
    if (!["ROLLING", "FAAB", "RESET_WEEKLY"].includes(String(body.waiverType))) {
      errors.push({ field: "waiverType", message: "Waiver type must be ROLLING, FAAB, or RESET_WEEKLY" });
    } else {
      data.waiverType = body.waiverType;
    }
  }

  if ("divisionWinnersTopSeeds" in body) {
    if (typeof body.divisionWinnersTopSeeds !== "boolean") {
      errors.push({ field: "divisionWinnersTopSeeds", message: "Must be true or false" });
    } else {
      data.divisionWinnersTopSeeds = body.divisionWinnersTopSeeds;
    }
  }

  for (const field of decimalFields) {
    if (!(field in body)) continue;
    const value = body[field];
    const number =
      typeof value === "number"
        ? value
        : typeof value === "string" && value.trim() !== ""
          ? Number(value)
          : NaN;
    const scaledNumber = number * 100;
    if (
      !Number.isFinite(number) ||
      Math.abs(number) > 99.99 ||
      Math.abs(Math.round(scaledNumber) - scaledNumber) > 1e-9
    ) {
      errors.push({
        field,
        message:
          "Must be a finite number between -99.99 and 99.99 with at most two decimal places",
      });
    } else {
      data[field] = number;
    }
  }

  return { errors, data };
}

async function getUserAndMembership(leagueId: string, email: string) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) return { user: null, membership: null };
  const membership = await prisma.leagueMembership.findUnique({
    where: { userId_leagueId: { userId: user.id, leagueId } },
    select: { role: true },
  });
  return { user, membership };
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json({ error: "You must be logged in to view settings", code: "UNAUTHORIZED" }, { status: 401 });
    }
    const { id } = await params;
    const league = await prisma.league.findUnique({
      where: { id },
      select: { id: true, maxTeams: true, _count: { select: { teams: true } } },
    });
    if (!league) {
      return NextResponse.json({ error: "League not found", code: "NOT_FOUND" }, { status: 404 });
    }
    const { membership } = await getUserAndMembership(id, session.user.email);
    if (!membership) {
      return NextResponse.json(
        {
          error: "You are not a member of this league",
          code: "FORBIDDEN",
        },
        { status: 403 }
      );
    }
    const settings = await prisma.leagueSettings.findUnique({ where: { leagueId: id } });
    if (!settings) {
      return NextResponse.json(
        { error: "League settings not found", code: "NOT_FOUND" },
        { status: 404 }
      );
    }
    return NextResponse.json({
      settings: { ...settings, maxTeams: league.maxTeams },
      role: membership.role,
      teamCount: league._count.teams,
    });
  } catch (error) {
    console.error("Get league settings error:", error);
    return NextResponse.json({ error: "An error occurred while fetching settings", code: "INTERNAL_ERROR" }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json({ error: "You must be logged in to update settings", code: "UNAUTHORIZED" }, { status: 401 });
    }
    const { id } = await params;
    const league = await prisma.league.findUnique({
      where: { id },
      select: { id: true, maxTeams: true },
    });
    if (!league) {
      return NextResponse.json({ error: "League not found", code: "NOT_FOUND" }, { status: 404 });
    }
    const { membership } = await getUserAndMembership(id, session.user.email);
    if (membership?.role !== "COMMISSIONER") {
      return NextResponse.json({ error: "Only the commissioner can update settings", code: "FORBIDDEN" }, { status: 403 });
    }
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Validation failed", code: "VALIDATION_ERROR", details: [{ field: "body", message: "A JSON object is required" }] }, { status: 400 });
    }
    const { errors, data } = validateSettings(body as Record<string, unknown>);
    if (errors.length > 0) {
      return NextResponse.json({ error: "Validation failed", code: "VALIDATION_ERROR", details: errors }, { status: 400 });
    }

    const { maxTeams, ...settingsData } = data;
    const nextMaxTeams = maxTeams === undefined ? undefined : (maxTeams as number);
    const currentSettings = await prisma.leagueSettings.findUnique({ where: { leagueId: id } });

    const effectiveMaxTeams = nextMaxTeams ?? league.maxTeams;
    const effectivePlayoffTeams =
      data.playoffTeams !== undefined
        ? (data.playoffTeams as number)
        : currentSettings?.playoffTeams;
    if (effectivePlayoffTeams !== undefined && effectivePlayoffTeams > effectiveMaxTeams) {
      return NextResponse.json(
        {
          error: "Validation failed",
          code: "VALIDATION_ERROR",
          details: [
            {
              field: nextMaxTeams !== undefined ? "maxTeams" : "playoffTeams",
              message: `Playoff teams can't exceed the number of teams (${effectiveMaxTeams})`,
            },
          ],
        },
        { status: 400 }
      );
    }

    let outcome: { settings: unknown; teamCount: number; maxTeams: number };
    try {
      outcome = await prisma.$transaction(async (tx) => {
        if (nextMaxTeams !== undefined) {
          await tx.league.update({ where: { id }, data: { maxTeams: nextMaxTeams } });
        }
        const teamCount = await tx.team.count({ where: { leagueId: id } });
        if (nextMaxTeams !== undefined && teamCount > nextMaxTeams) {
          throw new LeagueTooSmallError(teamCount);
        }
        const settings =
          Object.keys(settingsData).length > 0
            ? await tx.leagueSettings.update({ where: { leagueId: id }, data: settingsData })
            : currentSettings;
        return { settings, teamCount, maxTeams: effectiveMaxTeams };
      });
    } catch (error) {
      if (error instanceof LeagueTooSmallError) {
        return NextResponse.json(
          {
            error: "Validation failed",
            code: "VALIDATION_ERROR",
            details: [
              {
                field: "maxTeams",
                message: `${error.teamCount} teams have already joined, so the league needs at least ${error.teamCount} spots`,
              },
            ],
          },
          { status: 400 }
        );
      }
      throw error;
    }

    return NextResponse.json({
      settings: { ...(outcome.settings as Record<string, unknown>), maxTeams: outcome.maxTeams },
      teamCount: outcome.teamCount,
    });
  } catch (error) {
    console.error("Update league settings error:", error);
    return NextResponse.json({ error: "An error occurred while updating settings", code: "INTERNAL_ERROR" }, { status: 500 });
  }
}
