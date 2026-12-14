import { describe, expect, it } from "vitest";
import { nextWaiverClear } from "@/lib/waivers/policy";

describe("weekly waiver clear time", () => {
  it("uses the same 11:00 UTC cutoff as the scheduled waiver job", () => {
    expect(nextWaiverClear(new Date("2026-09-02T10:59:59Z"), 3).toISOString())
      .toBe("2026-09-02T11:00:00.000Z");
    expect(nextWaiverClear(new Date("2026-09-02T11:00:00Z"), 3).toISOString())
      .toBe("2026-09-09T11:00:00.000Z");
    expect(nextWaiverClear(new Date("2026-09-06T18:00:00Z"), 3).toISOString())
      .toBe("2026-09-09T11:00:00.000Z");
  });
});
