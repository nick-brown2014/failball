import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/cron";
import { expirePendingTrades } from "@/lib/trades/expiry";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await expirePendingTrades();
    return NextResponse.json({ expired: result.count });
  } catch (error) {
    console.error("sync/trades failed", error);
    return NextResponse.json({ error: "Unable to expire trades" }, { status: 500 });
  }
}
