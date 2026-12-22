import type { Prisma } from "@prisma/client";

const BASE_URL = "https://api.sportsdata.io/api/nfl/fantasy/json";

const FEEDS = {
  global: ["Teams", "Players", "FreeAgents", "FantasyPlayers", "FantasyPlayersIDP", "Timeframes"],
  season: ["Byes", "Rookies", "Standings", "PlayerSeasonStats", "FantasyDefenseBySeason",
    "PlayerSeasonProjectionStats", "FantasyDefenseProjectionsBySeason"],
  week: ["DfsSlatesByWeek", "PlayerGameStatsByWeek", "FantasyDefenseByGame",
    "PlayerGameProjectionStatsByWeek", "FantasyDefenseProjectionsByGame"],
  date: ["DfsSlatesByDate"],
} as const;

export type DiscoveryScope =
  | { type: "global" }
  | { type: "season"; season: string }
  | { type: "week"; season: string; week: number }
  | { type: "date"; date: string };
export type DiscoveryFeedName = (typeof FEEDS)[keyof typeof FEEDS][number];
export type DiscoveryRow = Prisma.InputJsonObject;

export function parseDiscoveryScope(
  type: string | null,
  season?: string | null,
  week?: string | null,
  date?: string | null,
): DiscoveryScope {
  if (type === "global" && !season && !week && !date) return { type };
  if (type === "date" && !season && !week && date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const parsed = new Date(date);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date) {
      return { type, date };
    }
  }
  if (!date && season && /^\d{4}(REG|POST|PRE)?$/.test(season)) {
    const seasonKey = season.length === 4 ? `${season}REG` : season;
    if (type === "season" && !week) return { type, season: seasonKey };
    if (type === "week" && week && /^(?:[1-9]|1\d|2[0-2])$/.test(week)) {
      return { type, season: seasonKey, week: Number(week) };
    }
  }
  throw new Error("Expected global, season with YYYY[REG|POST|PRE], week with season and week (1–22), or date with YYYY-MM-DD");
}

export function discoveryFeeds(scope: DiscoveryScope) {
  const key = scope.type === "global" ? "current" : scope.type === "date" ? scope.date :
    scope.type === "week" ? `${scope.season}/${scope.week}` : scope.season;
  const suffix = scope.type === "date"
    ? new Date(scope.date).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })
    : null;
  return FEEDS[scope.type].map((feed) => ({
    feed,
    scope: key,
    path: scope.type === "global" ? (feed === "Timeframes" ? "Timeframes/current" : feed) :
      scope.type === "date" ? `${feed}/${scope.date.slice(0, 4)}-${suffix!.toUpperCase()}-${scope.date.slice(-2)}` : `${feed}/${key}`,
  }));
}

export async function fetchDiscoveryFeed(path: string): Promise<DiscoveryRow[]> {
  const key = process.env.SDIO_API_KEY?.trim();
  if (!key) throw new Error("SDIO_API_KEY is not set");
  const base = process.env.SDIO_BASE_URL?.trim() || BASE_URL;
  const response = await fetch(`${base.replace(/\/+$/, "")}/${path}`, {
    cache: "no-store",
    headers: { "Ocp-Apim-Subscription-Key": key },
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  }).catch(() => { throw new Error(`Discovery Lab ${path} request failed`); });
  if (!response.ok) throw new Error(`Discovery Lab ${path} returned HTTP ${response.status}`);
  const payload: unknown = await response.json().catch(() => null);
  if (!Array.isArray(payload) || !payload.every((row) => row && typeof row === "object" && !Array.isArray(row))) {
    throw new Error(`Discovery Lab ${path} returned an invalid response`);
  }
  return payload as DiscoveryRow[];
}
