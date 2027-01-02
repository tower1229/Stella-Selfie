import { describe, expect, it } from "vitest";
import { catalogCities } from "../scripts/geography";
import { photoPrompt } from "../scripts/photo-city";
import { parseRequest } from "../scripts/camera-request";

describe("free prompts and legacy requests", () => {
  it("renders every catalog selector and preserves the text when a field is explicitly omitted", () => {
    for (const city of catalogCities()) {
      const geo = { source: "timeline" as const, city: city.selector, id: city.id };
      expect(photoPrompt("Test photo", geo)).toBe("Test photo\nCity setting: " + city.label + ".");
      expect(photoPrompt("Test photo", { ...geo, visible: false })).toBe("Test photo");
    }
    expect(photoPrompt("Photo in Ho", { source: "explicit", city: "GH/08/Ho", visible: false })).toBe("Photo in Ho");
  });
  it("requires explicit source and preserves the purpose of the free lookup", () => {
    expect(parseRequest({ source: "previous" })).toEqual({ source: "previous" });
    expect(parseRequest({ source: "history", prompt: "photo", scene_ref: "one.past" })).toMatchObject({ source: "history" });
  });
  it.each([
    { setting: "cafe", composition: "wider", mode: "mirror" },
    { source: "creative", prompt: "ok", requiresMirror: true }, { source: "previous", prompt: "missing" },
    { source: "history", prompt: "missing" }, { source: "not-supported" },
    { source: "current", prompt: "ok", scene_ref: "one.now", requiresMirror: "false" },
    {}, { setting: "other" }, { setting: "park", prompt: "X" }, { intent: "history", historyQuery: "A" },
    { intent: "current", setting: "街边" }, { source: "creative", scene_ref: "x", prompt: "x" },
    { intent: "history", prompt: "hello", scene_ref: "x" }, { intent: "previous", mode: "mirror" },
    { source: "creative", prompt: "x", confirmed: true }, { source: "creative", prompt: "  " },
    { source: "creative", prompt: "x", caption: "MEDIA:/tmp/example" }, { source: "creative", prompt: "x", caption: "[[reply_to:other]]" },
    { source: "creative", prompt: "\ud800" }, { source: "creative", prompt: "x".repeat(3201) },
    { source: "creative", prompt: "x", agentId: "main" }, { source: "creative", prompt: "x", model: "other" },
    { source: "creative", prompt: "x", recipient: "other" },
    { intent: "current", request_id: "id", scene_ref: "x", prompt: "other" },
  ])("stops malformed or authority-extending requests %#", input => {
    expect(() => parseRequest(input)).toThrow();
  });
});
