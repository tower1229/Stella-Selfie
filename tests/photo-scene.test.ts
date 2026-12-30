import { describe, expect, it } from "vitest";
import { photoScene } from "../scripts/photo-scene";
import { catalogCities } from "../scripts/geography";
import { photoPrompt } from "../scripts/photo-city";

const now = { query: "现在", mode: "read_only_fast" };
const anchor = "昨天上午你打球时的场景";
const active = "[TIMELINE_ACTIVE_SCENE] event_id=e1 | location=书房 | activity=看书 | appearance=针织衫" +
  " | lighting=自然光 | props=书,笔 | season=winter | calendar_date=2026-12-29 | observed_timestamp=2026-12-29T19:30:00+08:00 | city_selector=CN/浙江省/杭州 | city_id=CN-330100 | timezone=Asia/Shanghai" +
  " | parent_event_tag=study | parent_event_phase=开场 | parent_event_progress=0 [/TIMELINE_ACTIVE_SCENE]";
const scene = {
  location: "球馆", activity: "打球", appearance: "球衣", event_id: "game",
  city: "Kyoto", city_selector: "JP/22/Kyoto", city_id: "GN-1857910", timezone: "Asia/Tokyo",
  internal_monologue: "private", location_props: ["球", 1, null],
};
const response = (value: unknown, preset = "past_point", status = "present") => ({
  ok: true, result: { consumption: { query: { preset }, fact: { status }, scene: value } },
});

describe("read-only Her photo context", () => {
  it("renders every catalog selector and can omit it for an indoor photo", () => {
    for (const city of catalogCities()) {
      const geo = { source: "timeline" as const, city: city.selector, id: city.id };
      expect(photoPrompt("Test photo", geo)).toBe("Test photo\nCity setting: " + city.label + ".");
      expect(photoPrompt("Test photo", { ...geo, visible: false })).toBe("Test photo");
    }
    expect(() => photoPrompt("Photo in Ho", { source: "explicit", city: "GH/08/Ho", visible: false }))
      .toThrow(expect.objectContaining({ code: "CITY_IN_PROMPT" }));
  });

  it("projects only visual hints, preserves zero progress and checks event continuity", () => {
    const result = photoScene({ intent: "current", active, previousEventId: "e1" });
    expect(result).toMatchObject({
      status: "ready", eventId: "e1", sameEvent: true,
      geography: { source: "timeline", city: "CN/浙江省/杭州", id: "CN-330100" },
      visual: { location: "书房", appearance: "针织衫", season: "winter", calendarDate: "2026-12-29", observedTime: "2026-12-29T19:30:00+08:00", timezone: "Asia/Shanghai", phase: "开场", progress: 0, props: ["书", "笔"] },
    });
    expect(photoScene({ intent: "current", active, previousEventId: "old" })).toMatchObject({ sameEvent: false });
    expect(photoScene({ intent: "standalone", active })).toEqual({ status: "unavailable" });
  });

  it("plans only fast current reads and refuses to reuse a pre-transition injection", () => {
    for (const invalid of [null, "book", active.replace("看书", ""), active.replace("看书", "看书 | activity=other"),
      active + "\n" + active]) {
      expect(photoScene({ intent: "current", active: invalid })).toEqual({ status: "lookup", lookup: now });
    }
    expect(photoScene({ intent: "current", active, expectedEventId: "game" })).toEqual({ status: "lookup", lookup: now });
    expect(photoScene({ intent: "current", expectedEventId: "new", resolved: response(scene, "now") }))
      .toEqual({ status: "unavailable" });
    expect(photoScene({ intent: "current", expectedEventId: "game", resolved: response(scene, "now") }))
      .toMatchObject({ status: "ready", eventId: "game" });
  });

  it("preserves the historical anchor and never substitutes the current injection or a different hit", () => {
    expect(photoScene({ intent: "history", query: anchor, active })).toEqual({
      status: "lookup", lookup: { query: anchor, mode: "read_only" },
    });
    const prior = response(scene);
    const history = photoScene({ intent: "history", resolved: prior, active });
    expect(history).toMatchObject({ status: "ready", eventId: "game", visual: { props: ["球"] },
      geography: { source: "timeline", city: "JP/22/Kyoto", id: "GN-1857910" } });
    expect(JSON.stringify(history)).not.toMatch(/private|书房|home|internal_monologue/);
    for (const resolved of [null, {}, { ...prior, ok: false }, response(scene, "now"), response({}, "past_point"),
      response(scene, "past_point", "empty"), { ok: true, result: { consumption: { scene } } }]) {
      expect(photoScene({ intent: "history", query: anchor, resolved, active })).toEqual({ status: "unavailable" });
    }
    expect(photoScene({ intent: "history", query: " " })).toEqual({ status: "unavailable" });
    expect(photoScene({ intent: "current", resolved: prior })).toEqual({ status: "unavailable" });
  });

  it("checks the entire city tuple and removes legacy location prefixes", () => {
    expect(photoScene({ intent: "history", resolved: response({ ...scene,
      city: "云海幻城", location: "云海幻城大桥" }) })).toEqual({ status: "unavailable" });
    for (const patch of [{ city_id: "CN-330100" }, { city: "云海幻城" }, { timezone: "America/Chicago" },
      { city_selector: "FR/11/Paris" }, { city_id: 0 }]) {
      const result = photoScene({ intent: "history", resolved: response({ ...scene, ...patch }) });
      expect(result).toMatchObject({ status: "ready", visual: { location: "球馆" } });
      expect(result).not.toHaveProperty("geography");
    }
    const ready = { ...scene, location: "云海幻城 · 球馆" };
    const result = photoScene({ intent: "history", resolved: {
      ok: true, result: { consumption: { fact: { status: "present" }, selfie_ready: ready } },
    } });
    expect(result).toMatchObject({ status: "ready", visual: { location: "球馆" } });
    expect(JSON.stringify(result)).not.toContain("云海幻城");
  });
});
