import { getServerSession } from "next-auth";
import { NextResponse, type NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { DRAFT_POSITION_ORDER, lockDraft } from "@/lib/draft/service";
import { getDraftMember } from "@/lib/draft/state";
import prisma from "@/lib/prisma";

const MAX_QUEUE_SIZE = 100;

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "You must be logged in", code: "UNAUTHORIZED" }, { status: 401 });
  }
  const { id } = await params;
  const member = await getDraftMember(id, session.user.email);
  if (!member?.team) {
    return NextResponse.json({ error: "You need a team in this league", code: "FORBIDDEN" }, { status: 403 });
  }
  const teamId = member.team.id;
  const { action, externalPlayerId } = (await request.json().catch(() => null)) ?? {};
  if (typeof externalPlayerId !== "string" || !externalPlayerId ||
      !["add", "remove", "up", "down"].includes(action)) {
    return NextResponse.json({ error: "Invalid queue action", code: "VALIDATION_ERROR" }, { status: 400 });
  }
  const draft = await prisma.draft.findFirst({ where: { leagueId: id }, select: { id: true } });
  if (!draft) {
    return NextResponse.json({ error: "Draft not found", code: "NOT_FOUND" }, { status: 404 });
  }
  const scope = { draftId: draft.id, teamId };
  return prisma.$transaction(async (tx) => {
    await lockDraft(tx, draft.id);
    const current = await tx.draft.findUnique({
      where: { id: draft.id },
      select: { status: true, draftOrder: { where: { teamId }, select: { id: true } } },
    });
    if (!current?.draftOrder.length || current.status === "COMPLETED") {
      return NextResponse.json({ error: "Draft queue is closed", code: "INVALID_STATUS" }, { status: 409 });
    }

    const queue = await tx.draftQueueEntry.findMany({ where: scope, orderBy: { position: "asc" } });
    const index = queue.findIndex((entry) => entry.externalPlayerId === externalPlayerId);
    const where = { draftId_teamId_externalPlayerId: { ...scope, externalPlayerId } };
    if (action === "add" && index === -1) {
      if (queue.length >= MAX_QUEUE_SIZE) {
        return NextResponse.json({ error: "Your draft queue is full", code: "QUEUE_FULL" }, { status: 400 });
      }
      const [player, picked, rostered] = await Promise.all([
        tx.player.findFirst({
          where: { externalPlayerId, active: true, position: { in: DRAFT_POSITION_ORDER } },
          select: { externalPlayerId: true },
        }),
        tx.draftPick.findUnique({
          where: { draftId_externalPlayerId: { draftId: draft.id, externalPlayerId } },
          select: { id: true },
        }),
        tx.rosterSlot.findFirst({ where: { externalPlayerId, team: { leagueId: id } }, select: { id: true } }),
      ]);
      if (!player || picked || rostered) {
        return NextResponse.json({ error: "Player is no longer available", code: "PLAYER_UNAVAILABLE" }, { status: 409 });
      }
      await tx.draftQueueEntry.create({
        data: { ...scope, externalPlayerId, position: (queue.at(-1)?.position ?? 0) + 1 },
      });
    } else if (action === "remove" && index !== -1) {
      await tx.draftQueueEntry.delete({ where });
    } else if ((action === "up" || action === "down") && index !== -1) {
      const other = queue[index + (action === "up" ? -1 : 1)];
      if (other) {
        await tx.draftQueueEntry.update({ where, data: { position: 0 } });
        await tx.draftQueueEntry.update({
          where: { draftId_teamId_externalPlayerId: { ...scope, externalPlayerId: other.externalPlayerId } },
          data: { position: queue[index].position },
        });
        await tx.draftQueueEntry.update({ where, data: { position: other.position } });
      }
    }
    return NextResponse.json({ ok: true });
  }, { timeout: 15_000 });
}
