import type { AcquisitionEligibility } from "./policy";

export type WaiverAvailability = Pick<AcquisitionEligibility, "reason" | "claimsOpen"> & {
  clearsAt: string | null;
};

export function formatWaiverClear(time: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    timeZone, timeZoneName: "short",
  }).format(new Date(time));
}

export function waiverAvailabilityLabel(availability: WaiverAvailability, timeZone: string): string {
  if (availability.reason === "processing") {
    return availability.clearsAt
      ? `Claim deadline passed (${formatWaiverClear(availability.clearsAt, timeZone)}) · Awaiting processing`
      : "Claim deadline passed · Awaiting processing";
  }
  if (!availability.clearsAt) return "";
  const reason = availability.reason === "drop" ? "Recently dropped" : "Game locked";
  return `${reason} · Clears ${formatWaiverClear(availability.clearsAt, timeZone)}`;
}
