import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getInboxAlerts } from "@/lib/inbox";
import prisma from "@/lib/prisma";

async function viewer() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return null;
  return prisma.user.findUnique({
    where: { email: session.user.email }, select: { id: true, inboxEnabled: true },
  });
}

export async function GET() {
  const user = await viewer();
  if (!user) return NextResponse.json({ error: "Sign in to view your inbox" }, { status: 401 });
  const alerts = user.inboxEnabled ? await getInboxAlerts(user.id) : [];
  const receipts = alerts.length ? await prisma.inboxRead.findMany({
    where: { userId: user.id, alertKey: { in: alerts.map((alert) => alert.key) } },
    select: { alertKey: true },
  }) : [];
  const readKeys = new Set(receipts.map((receipt) => receipt.alertKey));
  return NextResponse.json({
    enabled: user.inboxEnabled,
    alerts: alerts.map((alert) => ({ ...alert, read: readKeys.has(alert.key) })),
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: Request) {
  const user = await viewer();
  if (!user) return NextResponse.json({ error: "Sign in to manage your inbox" }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (typeof body?.enabled === "boolean") {
    await prisma.user.update({ where: { id: user.id }, data: { inboxEnabled: body.enabled } });
    return NextResponse.json({ ok: true });
  }
  const action = typeof body?.read === "string" ? "read" : "dismiss";
  const alertKey = body?.[action];
  if (typeof alertKey !== "string" || !alertKey.length || alertKey.length > 160) {
    return NextResponse.json({ error: "Invalid inbox action" }, { status: 400 });
  }
  if (user.inboxEnabled && (await getInboxAlerts(user.id)).some((alert) => alert.key === alertKey)) {
    const data = [{ userId: user.id, alertKey }];
    if (action === "read") await prisma.inboxRead.createMany({ data, skipDuplicates: true });
    else await prisma.inboxDismissal.createMany({ data, skipDuplicates: true });
  }
  return NextResponse.json({ ok: true });
}
