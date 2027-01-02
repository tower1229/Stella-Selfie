import { afterEach, describe, it, vi, expect } from "vitest";
import { RecentShots } from "../scripts/recent-shots";

const original = { source: "a", instance: "private", observedAt: "2026-12-21T00:00:00Z", eventId: "a", digest: "A" };

describe("delivery evidence tied to the exact submitted record", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps reliable A and later uncertain B until a specific outcome resolves B", () => {
    const records = new RecentShots();
    const a = records.claim("first", "session", original, "窗边")!;
    const b = records.claim("second", "session", undefined, "街头")!;
    records.finish(b, "handed_off");
    records.finish(a, "delivered");
    expect(records.locate("session").candidates.map(c => c.intended)).toEqual(["街头", "窗边"]);
    records.requirePrevious("session", original);
    records.finish(b, "withdrawn");
    expect(records.locate("session").candidates.map(c => c.intended)).toEqual(["窗边"]);
    expect(records.locate("another").candidates).toEqual([]);
    expect(() => records.requirePrevious("session", { ...original, source: "other" })).toThrow();
  });

  it("ignores an older late delivery when a newer photo was already delivered", () => {
    const records = new RecentShots();
    const a = records.claim("first", "s", original, "A")!;
    const b = records.claim("second", "s", undefined, "B")!;
    records.finish(b, "delivered");
    records.finish(a, "delivered");
    expect(records.locate("s").candidates.map(c => c.intended)).toEqual(["B"]);
    expect(() => records.requirePrevious("s", original)).toThrow();
  });

  it("bounds lookups, preserves outstanding claims, and never revives expired or disposed records", () => {
    const records = new RecentShots();
    const pending = records.claim("pending", "s")!;
    const late = records.claim("earliest", "s", original)!;
    records.finish(late, "handed_off");
    for (let i = 0; i < 126; i++) records.finish(records.claim(String(i), "s")!, "handed_off");
    expect(records.locate("s").more).toBe(true);
    expect(records.locate("s").candidates).toHaveLength(5);
    expect(() => records.claim("full", "s")).toThrow();
    expect(records.claim("pending", "s")).toBeUndefined();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1_800_100);
    records.finish(late, "delivered");
    expect(records.locate("s").candidates).toEqual([]);
    expect(records.get("pending")).toBe(pending);
    records.clear();
    records.finish(pending, "delivered");
    expect(records.locate("s").candidates).toEqual([]);
  });
});
