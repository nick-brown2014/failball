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
    <span className="inline-flex flex-wrap items-center gap-2 text-xs font-medium">
      <Badge tone={tones[label]}>{label}</Badge>
      {stale && (
        <Badge tone="stale">
          Stale · latest score not verified
        </Badge>
      )}
    </span>
  );
}
