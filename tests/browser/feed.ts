import { createServer } from "node:http";
import { once } from "node:events";

export const players = [
  { player_id: "101", full_name: "Avery Alpha", position: "QB", team: "KC" },
  { player_id: "102", full_name: "Blake Bravo", position: "QB", team: "BUF" },
  { player_id: "103", full_name: "Casey Claim", position: "WR", team: "BUF" },
];

export async function startFeed(season: number) {
  const state = {
    playerFetches: 0,
    kickoff: new Date("2090-09-06T17:00:00.000Z"),
    gameStatus: "Scheduled",
    chartingFails: false,
    deliveryFails: false,
    playersFail: false,
  };
  const server = createServer((req, res) => {
    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    const score = { Season: season, Week: 1, ScoreID: 1010, HomeTeam: "KC", AwayTeam: "BUF" };
    const json = (value: unknown, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    if (pathname === "/players/nfl") {
      state.playerFetches++;
      return state.playersFail ? json({}, 503) :
        json(Object.fromEntries(players.map((player) => [player.player_id, { ...player, active: true }])));
    }
    if (pathname === "/player-ids.csv") return res.end("gsis_id,sleeper_id\n");
    if (pathname.startsWith("/projections/")) return json([]);
    if (pathname === `/scores/json/Schedules/${season}`) {
      return json([{ ...score, DateTimeUTC: state.kickoff.toISOString(), Status: state.gameStatus }]);
    }
    if (pathname === "/pbp/json/PlayByPlay/1010") {
      return json({ Score: score, Plays: [{
        PlayID: 1, QuarterName: "1", TimeRemaining: "12:00", Team: "KC", Opponent: "BUF",
        Type: "PassIntercepted", Description: "Avery Alpha pass intercepted",
        PlayStats: [{ PlayerID: 101, Team: "KC", PassingAttempts: 1, PassingInterceptions: 1 }],
      }] });
    }
    if (pathname === "/receiving") return state.chartingFails ? json({}, 503) : json([]);
    if (pathname === "/delivery") {
      req.resume();
      return json({}, state.deliveryFails ? 503 : 200);
    }
    return json({ error: `Unexpected feed request: ${pathname}` }, 404);
  });
  server.listen(3146, "127.0.0.1");
  await once(server, "listening");
  return {
    state,
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}
