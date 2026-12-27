import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareChat, releaseReferences, type ChatState } from "../scripts/chat";
import { SMOKE_PROMPTS } from "../scripts/smoke";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);

describe("final prompt handoff from the conversation Agent", () => {
  let root: string;
  let state: ChatState;
  beforeEach(() => {
    for (const key of ["Provider", "AvatarBlendEnabled", "AvatarAllowedRoots", "AvatarMaxRefs"]) vi.stubEnv(key, undefined);
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stella-final-prompt-"));
    fs.mkdirSync(path.join(root, "assets"));
    fs.writeFileSync(path.join(root, "assets/main.png"), png);
    fs.writeFileSync(path.join(root, "IDENTITY.md"), "Avatar: assets/main.png\n");
    fs.mkdirSync(path.join(root, "persona"));
    fs.writeFileSync(path.join(root, "persona/PERSONA_PROFILE.md"), [
      "## Soul",
      "- aesthetic_bias: warm sunlight",
      "## Appearance Tendencies",
      "- default_home_style: cream sweater and wool trousers",
      "- style_constraints: [avoid dark colors]",
    ].join("\n"));
    state = {
      agents: [{ id: "stella", workspace: root, agentDir: path.join(root, "auth") }],
      skills: {},
      providers: [{
        id: "google", models: ["gemini-3-pro-image"],
        capabilities: { edit: { enabled: true, maxInputImages: 5 } },
      }],
    };
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const base = { schemaVersion: 1 as const, agentId: "stella" };
  it("keeps unverified geography, private captions and metadata out of the image request", () => {
    const prompt = "A close-up by the window.";
    const caption = "门口见";
    for (const geography of [
      { city: "幻灯城", source: "timeline" as const },
      { city: "Paris", source: "persona" as const },
      { city: "Tokyo", timezone: "Asia/Shanghai", source: "timeline" as const },
      { city: "京都", source: "explicit" as const, visible: false },
    ]) {
      const prepared = prepareChat({ ...base, geography, prompt, caption }, state);
      expect(prepared.caption).toBe(caption);
      expect(prepared.toolInput.prompt).toBe(prompt);
      expect(prepared.toolInput).not.toHaveProperty("geography");
      expect(prepared.toolInput).not.toHaveProperty("caption");
      releaseReferences(state.agents[0], prepared.referenceToken);
    }
  });

  it("asks for clarification or recomposition before allocating avatar snapshots", () => {
    for (const prompt of ["Portrait\nCity setting: 幻灯城", "肖像，所在城市：幻灯城", "city_selector=US/Test"]) {
      expect(() => prepareChat({ ...base, prompt }, state)).toThrow(expect.objectContaining({ code: "CITY_IN_PROMPT" }));
    }
    for (const [geography, code] of [
      [{ city: "幻灯城", source: "explicit" }, "CITY_UNVERIFIED"],
      [{ city: "幻灯城", source: "timeline" }, "CITY_IN_PROMPT"],
      [{ city: "杭州", source: "timeline", verified: true }, "INPUT_INVALID"],
      [{ city: "杭州", source: "guess" }, "INPUT_INVALID"],
    ] as const) {
      const req = { ...base, prompt: "幻灯城的照片", geography } as Parameters<typeof prepareChat>[0];
      expect(() => prepareChat(req, state)).toThrow(expect.objectContaining({ code }));
    }
    expect(fs.existsSync(path.join(root, "stella-selfie"))).toBe(false);
  });
  const oldScene = {
    selfie_ready: { location: "Hangzhou", activity: "holding a phone", appearance: "white sweater and jeans" },
    scene: { city: "Hangzhou", framing_hint: "full body", location_props: ["shoes"] },
  };

  it.each([
    ...SMOKE_PROMPTS,
    "A mirror selfie of this person, in a red dress in snowy Sapporo, showing full body reflection.",
    "A first-person front-camera POV selfie of this person, smiling, red neckline, chest-up, dark neon.",
    "  自然光，胶片质感。\n窗边的近景。  ",
  ])("preserves the Agent's exact composition, crop and style: %s", prompt => {
    const request = {
      ...base, prompt, caption: "配文", mode: "mirror", sceneKind: "home", sparse: true,
      timeline: oldScene, skipPersonaOverlay: false,
      timelineActiveScene: "[TIMELINE_ACTIVE_SCENE] location=书房 | activity=拿着手机 | appearance=牛仔裤 [/TIMELINE_ACTIVE_SCENE]",
    };
    const result = prepareChat(request, state);
    expect(result.toolInput).toEqual({
      model: "google/gemini-3-pro-image", prompt, count: 1, images: [expect.any(String)],
    });
    expect(result.caption).toBe("配文");
    expect(request.timeline).toBe(oldScene);
    expect(releaseReferences(state.agents[0], result.referenceToken).released).toBe(true);
  });

  it.each([
    { timeline: { scene: { location_props: "single string" } } },
    { timeline: { scene: { location_props: [null, 1, {}] } } },
    { timeline: { selfie_ready: null, scene: false } },
    { timeline: 42, timelineActiveScene: {} },
    { timelineActiveScene: "[TIMELINE_ACTIVE_SCENE] location=stale [/TIMELINE_ACTIVE_SCENE]" },
    {},
  ])("optional metadata cannot change or block a complete prompt: %j", extra => {
    const prompt = "A close-up portrait in dark cyberpunk lighting.";
    const result = prepareChat({ ...base, prompt, ...extra }, state);
    expect(result.toolInput.prompt).toBe(prompt);
    releaseReferences(state.agents[0], result.referenceToken);
  });

  it("never builds a prompt from raw metadata or bypasses field validation", () => {
    for (const request of [
      { ...base, prompt: " ", timeline: oldScene },
      { ...base, prompt: "hi", sparse: true, target: "other" },
      { ...base, prompt: "hi", timeline: oldScene, count: 2 },
    ]) {
      expect(() => prepareChat(request, state)).toThrow(expect.objectContaining({ code: "INPUT_INVALID" }));
    }
    expect(fs.existsSync(path.join(root, "stella-selfie"))).toBe(false);
  });
});
