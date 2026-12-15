export function releaseGateEnv() {
  const database = process.env.F5_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5433/failball_e2e?schema=public";
  const url = new URL(database);
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.pathname !== "/failball_e2e" ||
      !["postgresql:", "postgres:"].includes(url.protocol)) {
    throw new Error("Release gate requires a local PostgreSQL database named failball_e2e");
  }
  return { DATABASE_URL: database, DIRECT_URL: database };
}
