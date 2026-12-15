import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { inviteErrors, invitePath, resolveInvite } from "@/lib/invites";
import prisma from "@/lib/prisma";
import JoinLeagueForm from "./JoinLeagueForm";

export default async function JoinLeaguePage({ searchParams }: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const { code } = await searchParams;
  const initialCode = typeof code === "string" ? code.trim().toUpperCase() : "";
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    const callbackUrl = initialCode ? invitePath(initialCode) : "/leagues/join";
    redirect(`/auth/signin?${new URLSearchParams({ callbackUrl })}`);
  }

  const invite = initialCode ? await resolveInvite(prisma, initialCode, session.user.id) : null;
  return <JoinLeagueForm
    key={initialCode}
    initialCode={initialCode}
    leagueName={invite?.state === "READY" ? invite.league.name : undefined}
    initialError={invite && invite.state !== "READY" ? inviteErrors[invite.state].error : undefined}
    alreadyJoinedId={invite?.state === "ALREADY_MEMBER" ? invite.league.id : undefined}
  />;
}
