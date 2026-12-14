import { describe, expect, it } from "vitest";
import { safeAuthReturn } from "@/lib/authReturn";
import { invitePath } from "@/lib/invites";
import { leagueOnboardingSteps } from "@/lib/leagueOnboarding";

describe("invite return paths", () => {
  it("keeps the invite code when auth resumes", () => {
    const path = invitePath("TEST2345");
    expect(safeAuthReturn(path)).toBe("/leagues/join?code=TEST2345");
  });

  it.each([null, "/ /example.com", "https://example.com", "//example.com", "/\\example.com",
    "/\t/example.com", "javascript:alert(1)", "/%2e%2e//example.com"])("rejects unsafe return target %s", (value) => {
    expect(safeAuthReturn(value)).toBe("/dashboard");
  });
});

describe("preseason onboarding", () => {
  const league = { leagueId: "league", teamId: "team", teamCount: 1, maxTeams: 4, hasInvite: false, draft: null, lineupSet: false };

  it("tracks the commissioner's invite and draft readiness independently", () => {
    const state = { ...league, role: "COMMISSIONER" as const };
    expect(leagueOnboardingSteps(state).map((step) => step.complete)).toEqual([true, false, false]);
    const draft = { status: "SCHEDULED" as const, scheduledAt: null, orderSize: 1 };
    expect(leagueOnboardingSteps({ ...state, hasInvite: true, draft }).map((step) => step.complete)).toEqual([true, true, true]);
    expect(leagueOnboardingSteps({ ...state, teamCount: 4, draft }).map((step) => step.complete)).toEqual([true, true, false]);
  });

  it("unlocks the member's own lineup when the draft completes and tracks its save", () => {
    const state = { ...league, role: "MEMBER" as const };
    expect(leagueOnboardingSteps(state).map((step) => step.complete)).toEqual([true, false, false]);
    expect(leagueOnboardingSteps(state)[2].action).toBeUndefined();
    const draft = { status: "COMPLETED" as const, scheduledAt: null, orderSize: 1 };
    expect(leagueOnboardingSteps({ ...state, draft })[2]).toMatchObject({
      complete: false, action: { href: "/leagues/league/teams/team#weekly-lineup" },
    });
    expect(leagueOnboardingSteps({ ...state, draft, lineupSet: true })[2].complete).toBe(true);
  });
});
