import { PLAYOFF_SPOT_LABELS, type PlayoffSpot } from "@/lib/schedule/standings";

export default function PlayoffSpotBadge({ spot }: { spot: PlayoffSpot }) {
  return (
    <span className="ui-badge" data-tone={spot === "CLINCHED" ? "final" : "provisional"}>
      {PLAYOFF_SPOT_LABELS[spot]}
    </span>
  );
}
