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
  return NextResponse.json({
    enabled: user.inboxEnabled,
    alerts: user.inboxEnabled ? await getInboxAlerts(user.id) : [],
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
  if (typeof body?.dismiss !== "string" || body.dismiss.length > 160) {
    return NextResponse.json({ error: "Invalid inbox action" }, { status: 400 });
  }
  const alertKey = body.dismiss;
  if (user.inboxEnabled && (await getInboxAlerts(user.id)).some((alert) => alert.key === alertKey)) {
    await prisma.inboxDismissal.createMany({ data: [{ userId: user.id, alertKey }], skipDuplicates: true });
  }
  return NextResponse.json({ ok: true });
}
