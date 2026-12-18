import { scoreStatus } from "@/lib/realtime/liveScoreState";
import { Badge, type BadgeTone } from "./ui";

const tones: Record<ReturnType<typeof scoreStatus>["label"], BadgeTone> = {
  "Final": "final",
  "Final · Stat-corrected": "corrected",
  "Provisional": "provisional",
  "Scheduled": "scheduled",
};

export default function ScoreStatusBadge({ label, stale }: ReturnType<typeof scoreStatus>) {
  return (
    <span className="score-status">
      <Badge tone={tones[label]}><span aria-hidden="true" className="score-status-mark" />{label}</Badge>
      {stale && (
        <Badge tone="stale">
          Stale · latest score not verified
        </Badge>
      )}
    </span>
  );
}
