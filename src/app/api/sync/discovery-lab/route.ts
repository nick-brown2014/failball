import { NextResponse, type NextRequest } from "next/server";
import { requireCronAuth } from "@/lib/cron";
import { parseDiscoveryScope } from "@/lib/nfl/providers/discoveryLab";
import { syncDiscoveryLab } from "@/lib/nfl/syncDiscoveryLab";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function handle(request: NextRequest) {
  const unauthorized = requireCronAuth(request);
  if (unauthorized) return unauthorized;

  if (!process.env.SDIO_API_KEY?.trim()) {
    return NextResponse.json({ error: "Discovery Lab sync is not configured" }, { status: 503 });
  }

  const params = request.nextUrl.searchParams;
  let scope;
  try {
    scope = parseDiscoveryScope(params.get("scope"), params.get("season"), params.get("week"), params.get("date"));
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }

  try {
    const result = await syncDiscoveryLab(scope);
    const ok = Object.keys(result.errors).length === 0;
    return NextResponse.json({ ok, ...result }, { status: ok ? 200 : 502 });
  } catch (error) {
    console.error("sync/discovery-lab failed", error);
    return NextResponse.json({ error: "Discovery Lab sync failed" }, { status: 502 });
  }
}

export const GET = handle;
export const POST = handle;
