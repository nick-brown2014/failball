import { scoreStatus } from "@/lib/realtime/liveScoreState";

const colors = {
  "Final": "bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-100",
  "Final · Stat-corrected": "bg-purple-100 text-purple-900 dark:bg-purple-900 dark:text-purple-100",
  "Provisional": "bg-sky-100 text-sky-900 dark:bg-sky-900 dark:text-sky-100",
  "Scheduled": "bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-100",
};

export default function ScoreStatusBadge({ label, stale }: ReturnType<typeof scoreStatus>) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs font-medium">
      <span className={`rounded-full px-2 py-1 ${colors[label]}`}>{label}</span>
      {stale && (
        <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-900 dark:bg-amber-900 dark:text-amber-100">
          Stale · latest score not verified
        </span>
      )}
    </span>
  );
}
