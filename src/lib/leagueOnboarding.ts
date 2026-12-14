import type { DraftStatus, MemberRole } from "@prisma/client";

export interface LeagueOnboarding {
  hasInvite: boolean;
  draft: { status: DraftStatus; scheduledAt: string | null; orderSize: number } | null;
  lineupSet: boolean;
}

type OnboardingStep = {
  label: string;
  complete: boolean;
  description?: string;
  action?: { label: string; href?: string };
};

export function leagueOnboardingSteps({
  role, leagueId, teamId, teamCount, maxTeams, hasInvite, draft, lineupSet,
}: LeagueOnboarding & {
  role: MemberRole;
  leagueId: string;
  teamId?: string;
  teamCount: number;
  maxTeams: number;
}): OnboardingStep[] {
  const draftPath = `/leagues/${leagueId}/draft`;
  const draftComplete = draft?.status === "COMPLETED";
  if (role === "COMMISSIONER") {
    const full = teamCount >= maxTeams;
    const draftReady = !!draft && (draft.status !== "SCHEDULED" || draft.orderSize === teamCount);
    return [
      { label: "Create your league", complete: true },
      {
        label: "Invite members",
        complete: full || hasInvite || teamCount > 1,
        description: `${teamCount} of ${maxTeams} teams joined.`,
        action: !full && (!draft || draft.status === "SCHEDULED") ? { label: "Get invite link" } : undefined,
      },
      {
        label: "Get the draft ready",
        complete: draftReady,
        description: !draft ? "Create the draft in the draft room."
          : !draftReady ? "Update the draft order to include all teams."
          : draft.status === "SCHEDULED" && !draft.scheduledAt ? "Draft order is ready. You can also set a draft time." : undefined,
        action: { label: "Open draft room", href: draftPath },
      },
    ];
  }

  return [
    { label: "Join the league", complete: true },
    {
      label: "Draft your team",
      complete: draftComplete,
      description: !draft ? "Your commissioner hasn’t created the draft yet." : undefined,
      action: { label: "Open draft room", href: draftPath },
    },
    {
      label: "Set your first lineup",
      complete: draftComplete && lineupSet,
      description: !draftComplete ? "Available after the draft." : undefined,
      action: draftComplete && teamId
        ? { label: "Open your lineup", href: `/leagues/${leagueId}/teams/${teamId}#weekly-lineup` } : undefined,
    },
  ];
}
