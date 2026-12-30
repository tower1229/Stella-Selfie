import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  hasPersonaVisualHints,
  parsePersonaVisualStyle,
  readPersonaVisualStyle,
} from "../scripts/persona-style";

describe("persona-style read-only parser (SF-1)", () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stella-persona-style-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("extracts all contract visual/aesthetic fields from a complete PERSONA_PROFILE.md", () => {
    const markdown = [
      "# PERSONA_PROFILE",
      "",
      "## Meta",
      "- schema_version: 1.0",
      "- home_city: Hangzhou",
      "- home_country: CN",
      "- home_timezone: Asia/Shanghai",
      "",
      "## Identity",
      "- display_name: Stella",
      "- age: 26",
      "- gender: Female",
      "- life_stage: young_professional",
      "- base_environment: 采光极佳的个人温馨公寓",
      "",
      "## Soul",
      "- temperament: warm",
      "- aesthetic_bias: 暖阳自然胶片感",
      "",
      "## Appearance Tendencies",
      "- default_home_style: 浅米色针织家居服",
      "- default_outing_style: 浅色针织开衫配高腰牛仔裤",
      "- default_exercise_style: 雾霾蓝运动背心与瑜伽裤",
      "- style_constraints:",
      "  - 不穿亮片或夸张礼服",
      "  - 保持清透自然淡妆",
      "  - 不穿亮片或夸张礼服",
      "- appearance_priority: 自然干净与舒适质感",
      "",
      "## Scene Anchors",
      "- plausible_locations: [咖啡馆, 书店]",
    ].join("\r\n");

    const parsed = parsePersonaVisualStyle(markdown);
    expect(parsed).toEqual({
      found: true,
      home_city: "Hangzhou",
      home_city_selector: "CN/浙江省/杭州",
      home_city_id: "CN-330100",
      base_environment: "采光极佳的个人温馨公寓",
      aesthetic_bias: "暖阳自然胶片感",
      default_home_style: "浅米色针织家居服",
      default_outing_style: "浅色针织开衫配高腰牛仔裤",
      default_exercise_style: "雾霾蓝运动背心与瑜伽裤",
      style_constraints: ["不穿亮片或夸张礼服", "保持清透自然淡妆"],
      appearance_priority: "自然干净与舒适质感",
    });
    expect(hasPersonaVisualHints(parsed)).toBe(true);
  });

  it("returns no hints for identity-only or unrelated profile fields", () => {
    const profile = "## Identity\n- display_name: name\n- age: 26\n- gender: Female\n- life_stage: private\n";
    expect(parsePersonaVisualStyle(profile)).toEqual({ found: false, style_constraints: [] });
  });

  it("discards invalid or ambiguous geography and its environment while preserving independent style", () => {
    for (const fields of ["home_city: 幻灯城", "home_city: Paris",
      "home_city: 杭州\n- home_city_id: GN-1850147", "home_city: Tokyo\n- home_timezone: Asia/Shanghai"]) {
      const style = parsePersonaVisualStyle("## Meta\n- " + fields +
        "\n## Identity\n- base_environment: private city details\n## Soul\n- aesthetic_bias: soft light");
      expect(style).toEqual({ found: true, style_constraints: [], aesthetic_bias: "soft light" });
    }
  });

  it("supports inline bracket lists, bold keys, and fenced YAML blocks", () => {
    const markdown = [
      "# PERSONA_PROFILE",
      "",
      "## Meta",
      "```yaml",
      "home_city: Shanghai",
      "```",
      "",
      "## Soul",
      "- **aesthetic_bias:** 清冷日系胶片",
      "",
      "## Appearance Tendencies",
      "- style_constraints: [低饱和度配色, 避免浓妆]",
    ].join("\n");

    const parsed = parsePersonaVisualStyle(markdown);
    expect(parsed.found).toBe(true);
    expect(parsed.home_city).toBe("Shanghai");
    expect(parsed.aesthetic_bias).toBe("清冷日系胶片");
    expect(parsed.style_constraints).toEqual(["低饱和度配色", "避免浓妆"]);
  });

  it("handles partial fields, empty sections, and malformed lines without throwing", () => {
    const markdown = [
      "# PERSONA_PROFILE",
      "",
      "## Soul",
      "Some free-form prose that should be ignored safely.",
      "- aesthetic_bias: 柔和自然光",
      "",
      "## Appearance Tendencies",
      "- style_constraints: []",
    ].join("\n");

    const parsed = parsePersonaVisualStyle(markdown);
    expect(parsed).toEqual({
      found: true,
      aesthetic_bias: "柔和自然光",
      style_constraints: [],
    });
    expect(parsed.home_city).toBeUndefined();
    expect(parsed.default_home_style).toBeUndefined();
    expect(hasPersonaVisualHints(parsed)).toBe(true);
  });

  it("silently degrades when persona/PERSONA_PROFILE.md is missing or empty", () => {
    const missing = readPersonaVisualStyle(root);
    expect(missing).toEqual({ found: false, style_constraints: [] });
    expect(hasPersonaVisualHints(missing)).toBe(false);

    fs.mkdirSync(path.join(root, "persona"), { recursive: true });
    fs.writeFileSync(path.join(root, "persona", "PERSONA_PROFILE.md"), "   \n", "utf8");
    expect(readPersonaVisualStyle(root)).toEqual({ found: false, style_constraints: [] });
  });

  it("reads persona/PERSONA_PROFILE.md from workspace and blocks escaping symlinks", () => {
    fs.mkdirSync(path.join(root, "persona"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "persona", "PERSONA_PROFILE.md"),
      "# PERSONA_PROFILE\n\n## Meta\n- home_city: Hangzhou\n\n## Soul\n- aesthetic_bias: 暖阳胶片\n",
      "utf8",
    );
    expect(readPersonaVisualStyle(root)).toMatchObject({
      found: true,
      home_city: "Hangzhou",
      aesthetic_bias: "暖阳胶片",
      style_constraints: [],
    });

    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "stella-outside-"));
    try {
      const outsideProfile = path.join(outside, "PERSONA_PROFILE.md");
      fs.writeFileSync(outsideProfile, "# PERSONA_PROFILE\n\n## Meta\n- home_city: Secret\n", "utf8");
      fs.rmSync(path.join(root, "persona"), { recursive: true, force: true });
      fs.symlinkSync(outside, path.join(root, "persona"), "junction");
      expect(readPersonaVisualStyle(root)).toEqual({ found: false, style_constraints: [] });
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it("matches the shared PERSONA_PROFILE.md golden conformance fixture", () => {
    const goldenPath = path.resolve(__dirname, "./fixtures/persona-profile-golden.json");
    const golden = JSON.parse(fs.readFileSync(goldenPath, "utf8"));
    const parsed = parsePersonaVisualStyle(golden.markdown);
    expect(parsed.found).toBe(true);
    expect(parsed.home_city).toBe(golden.expected.home_city);
    expect(parsed.home_city_id).toBe(golden.expected.home_city_id);
    expect(parsed.home_city_selector).toBe(golden.expected.home_city_selector);
    expect(parsed.base_environment).toBe(golden.expected.base_environment);
    expect(parsed.aesthetic_bias).toBe(golden.expected.aesthetic_bias);
    expect(parsed.default_home_style).toBe(golden.expected.default_home_style);
    expect(parsed.default_outing_style).toBe(golden.expected.default_outing_style);
    expect(parsed.style_constraints).toEqual(golden.expected.style_constraints);
  });
});
