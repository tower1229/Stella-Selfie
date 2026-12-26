import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applyPersonaStyleOverlay,
  composeSelfiePrompt,
  hasUsableTimelineVisualScene,
  isWrappedSelfieTemplate,
  parseTimelineActiveScene,
  prepareChat,
  releaseReferences,
  type ChatState,
  type TimelineSceneContext,
} from "../scripts/chat";
import { InputError } from "../scripts/errors";
import type { PersonaVisualStyle } from "../scripts/persona-style";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);

const personaStyle: PersonaVisualStyle = {
  found: true,
  home_city: "Hangzhou",
  age: "26",
  gender: "Female",
  life_stage: "young_professional",
  base_environment: "采光极佳的个人温馨公寓",
  aesthetic_bias: "暖阳自然胶片感",
  default_home_style: "浅米色针织家居服",
  default_outing_style: "浅色针织开衫配高腰牛仔裤",
  default_exercise_style: "雾霾蓝运动背心与瑜伽裤",
  style_constraints: ["不穿亮片", "保持自然淡妆"],
  appearance_priority: "干净舒适质感",
};

const timelineContext: TimelineSceneContext = {
  selfie_ready: {
    location: "街角独立咖啡馆窗边",
    activity: "喝手冲咖啡看书",
    appearance: "浅卡其风衣配米白针织衫",
    emotion: "平静放松",
    time_of_day: "late afternoon",
  },
  scene: {
    city: "Hangzhou",
    local_timestamp: "2026-12-26 16:30",
    location_props: ["手冲咖啡杯", "纸质书"],
    lighting_hint: "斜照暖色窗光",
    framing_hint: "chest-up by window",
  },
};

describe("4-level selfie prompt fusion & [TIMELINE_ACTIVE_SCENE] reuse (SF-2)", () => {
  it("Level 1 > Level 2 > Level 3 > Level 4: explicit user requirements override timeline, persona defaults, and fallback", () => {
    const prompt = composeSelfiePrompt({
      mode: "direct",
      explicitContext: "standing on a snowy balcony smiling brightly",
      explicitLocation: "北海道雪景阳台",
      explicitOutfit: "酒红色羊毛大衣",
      timeline: timelineContext,
      personaStyle,
      fallbackContext: "FALLBACK_SHOULD_NOT_APPEAR",
    });

    expect(prompt).toContain("A first-person front-camera POV selfie of this person taken at arm's length");
    expect(prompt).toContain("standing on a snowy balcony smiling brightly");
    expect(prompt).toContain("北海道雪景阳台");
    expect(prompt).toContain("酒红色羊毛大衣");
    expect(prompt).not.toContain("街角独立咖啡馆窗边");
    expect(prompt).not.toContain("浅卡其风衣配米白针织衫");
    expect(prompt).not.toContain("采光极佳的个人温馨公寓");
    expect(prompt).not.toContain("浅米色针织家居服");
    expect(prompt).not.toContain("FALLBACK_SHOULD_NOT_APPEAR");
  });

  it("Level 2 > Level 3 > Level 4: active timeline wins over persona default outfit/environment while overlaying aesthetic_bias & style_constraints", () => {
    const prompt = composeSelfiePrompt({
      mode: "mirror",
      timeline: timelineContext,
      personaStyle,
      fallbackContext: "FALLBACK_SHOULD_NOT_APPEAR",
    });

    expect(prompt).toContain("喝手冲咖啡看书 at 街角独立咖啡馆窗边");
    expect(prompt).toContain("wearing 浅卡其风衣配米白针织衫");
    expect(prompt).toContain("斜照暖色窗光");
    expect(prompt).toContain("手冲咖啡杯, 纸质书");
    expect(prompt).toContain("aesthetic: 暖阳自然胶片感");
    expect(prompt).toContain("style constraints: 不穿亮片; 保持自然淡妆");
    expect(prompt).not.toContain("采光极佳的个人温馨公寓");
    expect(prompt).not.toContain("浅米色针织家居服");
    expect(prompt).not.toContain("FALLBACK_SHOULD_NOT_APPEAR");
  });

  it("Level 3 > Level 4: sparse request without timeline uses PERSONA_PROFILE aesthetic, default outfit per sceneKind, and base_environment", () => {
    const homePrompt = composeSelfiePrompt({
      mode: "mirror",
      personaStyle,
      sceneKind: "home",
      fallbackContext: "FALLBACK_SHOULD_NOT_APPEAR",
    });
    expect(homePrompt).toContain("at 采光极佳的个人温馨公寓");
    expect(homePrompt).toContain("wearing 浅米色针织家居服");
    expect(homePrompt).toContain("aesthetic: 暖阳自然胶片感");
    expect(homePrompt).toContain("style constraints: 不穿亮片; 保持自然淡妆");
    expect(homePrompt).toContain("appearance focus: 干净舒适质感");
    expect(homePrompt).not.toContain("FALLBACK_SHOULD_NOT_APPEAR");

    const outingPrompt = composeSelfiePrompt({
      mode: "third_person",
      personaStyle,
      sceneKind: "outing",
    });
    expect(outingPrompt).toContain("A natural third-person photo of this person");
    expect(outingPrompt).toContain("wearing 浅色针织开衫配高腰牛仔裤");

    const exercisePrompt = composeSelfiePrompt({
      mode: "mirror",
      personaStyle,
      sceneKind: "exercise",
    });
    expect(exercisePrompt).toContain("wearing 雾霾蓝运动背心与瑜伽裤");
  });

  it("Level 4 fallback: sparse request with neither timeline nor persona profile degrades cleanly", () => {
    const prompt = composeSelfiePrompt({
      mode: "mirror",
      personaStyle: { found: false, style_constraints: [] },
      fallbackContext: "relaxed indoor everyday moment",
    });
    expect(prompt).toBe(
      "A mirror selfie of this person, relaxed indoor everyday moment, showing full body reflection.",
    );
  });

  it("parses Her v3.0 injected [TIMELINE_ACTIVE_SCENE] block and checks visual completeness", () => {
    const injected =
      "[TIMELINE_ACTIVE_SCENE] event_id=evt-1 | location=西湖边咖啡馆 | activity=喝拿铁看风景 | appearance=米白色针织开衫 | emotion=惬意 | time_of_day=afternoon | lighting=柔和自然窗光 | framing=chest-up | props=咖啡杯,笔记本 [/TIMELINE_ACTIVE_SCENE]";
    const parsed = parseTimelineActiveScene(injected);
    expect(parsed).toEqual({
      selfie_ready: {
        location: "西湖边咖啡馆",
        activity: "喝拿铁看风景",
        appearance: "米白色针织开衫",
        emotion: "惬意",
        time_of_day: "afternoon",
      },
      scene: {
        lighting_hint: "柔和自然窗光",
        framing_hint: "chest-up",
        location_props: ["咖啡杯", "笔记本"],
      },
    });
    expect(hasUsableTimelineVisualScene(parsed)).toBe(true);

    const incomplete = parseTimelineActiveScene(
      "[TIMELINE_ACTIVE_SCENE] event_id=evt-2 | location=家里 | lighting=暖光 [/TIMELINE_ACTIVE_SCENE]",
    );
    expect(hasUsableTimelineVisualScene(incomplete)).toBe(false);
    expect(parseTimelineActiveScene("no active scene here")).toBeNull();
  });

  it("applyPersonaStyleOverlay appends missing aesthetic/constraints non-destructively without duplicating", () => {
    const base = "A mirror selfie of this person, wearing a red coat, showing full body reflection.";
    const overlaid = applyPersonaStyleOverlay(base, personaStyle);
    expect(overlaid).toContain(base);
    expect(overlaid).toContain("aesthetic: 暖阳自然胶片感");
    expect(overlaid).toContain("style constraints: 不穿亮片; 保持自然淡妆");

    // Calling again does not duplicate already-present terms
    expect(applyPersonaStyleOverlay(overlaid, personaStyle)).toBe(overlaid);
  });
});

describe("prepareChat persona-style and [TIMELINE_ACTIVE_SCENE] integration", () => {
  let root: string;
  let state: ChatState;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stella-chat-fusion-"));
    fs.mkdirSync(path.join(root, "assets"), { recursive: true });
    fs.writeFileSync(path.join(root, "assets/main.png"), png);
    fs.writeFileSync(path.join(root, "IDENTITY.md"), "- Avatar: ./assets/main.png\n");
    state = {
      agents: [{ id: "stella", workspace: root, agentDir: path.join(root, "auth") }],
      skills: {},
      providers: [
        {
          id: "google",
          models: ["gemini-3-pro-image"],
          capabilities: {
            edit: { enabled: true, maxInputImages: 5 },
            geometry: { resolutions: ["1K", "2K", "4K"], aspectRatios: ["3:4"] },
          },
        },
      ],
    };
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("leaves prompt untouched when PERSONA_PROFILE.md does not exist", () => {
    const prompt = "A mirror selfie of this person, at a cafe, showing full body reflection.";
    const prepared = prepareChat({ schemaVersion: 1, agentId: "stella", prompt }, state);
    expect(prepared.toolInput.prompt).toBe(prompt);
    releaseReferences(state.agents[0], prepared.referenceToken);
  });

  it("overlays PERSONA_PROFILE.md aesthetic/constraints and reuses [TIMELINE_ACTIVE_SCENE] when present", () => {
    fs.mkdirSync(path.join(root, "persona"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "persona", "PERSONA_PROFILE.md"),
      [
        "# PERSONA_PROFILE",
        "",
        "## Identity",
        "- base_environment: 采光极佳的个人温馨公寓",
        "",
        "## Soul",
        "- aesthetic_bias: 暖阳自然胶片感",
        "",
        "## Appearance Tendencies",
        "- default_home_style: 浅米色针织家居服",
        "- style_constraints: [不穿亮片]",
      ].join("\n"),
      "utf8",
    );

    const standard = prepareChat(
      {
        schemaVersion: 1,
        agentId: "stella",
        prompt: "A mirror selfie of this person, at a bookstore, showing full body reflection.",
      },
      state,
    );
    expect(standard.toolInput.prompt).toContain("at a bookstore");
    expect(standard.toolInput.prompt).toContain("aesthetic: 暖阳自然胶片感");
    expect(standard.toolInput.prompt).toContain("style constraints: 不穿亮片");
    releaseReferences(state.agents[0], standard.referenceToken);

    const reused = prepareChat(
      {
        schemaVersion: 1,
        agentId: "stella",
        prompt: "发张自拍",
        sparse: true,
        mode: "direct",
        timelineActiveScene:
          "[TIMELINE_ACTIVE_SCENE] event_id=e1 | location=西湖边咖啡馆 | activity=喝手冲咖啡 | appearance=米白针织开衫 | lighting=暖色窗光 [/TIMELINE_ACTIVE_SCENE]",
      },
      state,
    );
    expect(reused.toolInput.prompt).toContain("喝手冲咖啡 at 西湖边咖啡馆");
    expect(reused.toolInput.prompt).toContain("wearing 米白针织开衫");
    expect(reused.toolInput.prompt).toContain("aesthetic: 暖阳自然胶片感");
    releaseReferences(state.agents[0], reused.referenceToken);
  });

  it("never double-wraps an already-templated prompt when timelineActiveScene is also passed without sparse=true", () => {
    fs.mkdirSync(path.join(root, "persona"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "persona", "PERSONA_PROFILE.md"),
      "# PERSONA_PROFILE\n\n## Soul\n- aesthetic_bias: 暖阳自然胶片感\n\n## Appearance Tendencies\n- style_constraints: [不穿亮片]\n",
      "utf8",
    );

    const activeScene =
      "[TIMELINE_ACTIVE_SCENE] event_id=e2 | location=西湖边咖啡馆 | activity=喝手冲咖啡 | appearance=米白针织开衫 | lighting=暖色窗光 [/TIMELINE_ACTIVE_SCENE]";

    const cases: Array<{ mode: "mirror" | "direct" | "third_person"; prompt: string; prefix: string; suffix: string }> = [
      {
        mode: "mirror",
        prompt: "A mirror selfie of this person, at a bookstore wearing a cream knit sweater, showing full body reflection.",
        prefix: "A mirror selfie of this person",
        suffix: "showing full body reflection",
      },
      {
        mode: "direct",
        prompt:
          "A first-person front-camera POV selfie of this person taken at arm's length, smiling by a cafe window, close-up to chest-up framing, looking directly into the lens, no phone or selfie-taking hand visible in frame.",
        prefix: "A first-person front-camera POV selfie of this person",
        suffix: "no phone or selfie-taking hand visible in frame",
      },
      {
        mode: "third_person",
        prompt: "A natural third-person photo of this person, strolling along a riverside path, natural composition, not a selfie.",
        prefix: "A natural third-person photo of this person",
        suffix: "natural composition, not a selfie",
      },
    ];

    for (const item of cases) {
      expect(isWrappedSelfieTemplate(item.prompt)).toBe(true);
      const prepared = prepareChat(
        {
          schemaVersion: 1,
          agentId: "stella",
          prompt: item.prompt,
          mode: item.mode,
          timelineActiveScene: activeScene,
        },
        state,
      );
      expect(prepared.toolInput.prompt.split(item.prefix).length - 1).toBe(1);
      expect(prepared.toolInput.prompt.split(item.suffix).length - 1).toBe(1);
      expect(prepared.toolInput.prompt).toContain("aesthetic: 暖阳自然胶片感");
      expect(prepared.toolInput.prompt).toContain("style constraints: 不穿亮片");
      releaseReferences(state.agents[0], prepared.referenceToken);
    }
  });

  it("respects skipPersonaOverlay=true for contrasting Level 1 styles and validates its type", () => {
    fs.mkdirSync(path.join(root, "persona"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "persona", "PERSONA_PROFILE.md"),
      "# PERSONA_PROFILE\n\n## Soul\n- aesthetic_bias: 偏爱明亮温暖色彩\n\n## Appearance Tendencies\n- style_constraints: [绝不阴暗沉闷]\n",
      "utf8",
    );

    const cyberpunkPrompt =
      "A mirror selfie of this person, dark neon cyberpunk alley at midnight wearing a black techwear jacket, showing full body reflection.";
    const prepared = prepareChat(
      {
        schemaVersion: 1,
        agentId: "stella",
        prompt: cyberpunkPrompt,
        skipPersonaOverlay: true,
      },
      state,
    );
    expect(prepared.toolInput.prompt).toBe(cyberpunkPrompt);
    expect(prepared.toolInput.prompt).not.toContain("aesthetic:");
    expect(prepared.toolInput.prompt).not.toContain("style constraints:");
    releaseReferences(state.agents[0], prepared.referenceToken);

    const composed = composeSelfiePrompt({
      mode: "mirror",
      explicitContext: "dark cyberpunk neon studio",
      personaStyle,
      skipPersonaOverlay: true,
    });
    expect(composed).toContain("dark cyberpunk neon studio");
    expect(composed).not.toContain("aesthetic:");
    expect(composed).not.toContain("style constraints:");

    expect(() =>
      prepareChat(
        {
          schemaVersion: 1,
          agentId: "stella",
          prompt: cyberpunkPrompt,
          skipPersonaOverlay: "yes" as unknown as boolean,
        },
        state,
      ),
    ).toThrow(InputError);
  });

  it("validates optional fusion fields and handles sparse/structured timeline requests cleanly", () => {
    const base = { schemaVersion: 1 as const, agentId: "stella", prompt: "发张自拍" };
    expect(() => prepareChat({ ...base, mode: "tourist" as never }, state)).toThrow("Invalid selfie mode");
    expect(() => prepareChat({ ...base, sceneKind: "work" as never }, state)).toThrow("Invalid scene kind");
    expect(() => prepareChat({ ...base, sparse: "true" as never }, state)).toThrow("sparse must be a boolean");
    expect(() => prepareChat({ ...base, timeline: "invalid" as never }, state)).toThrow("timeline must be an object");
    expect(() => prepareChat({ ...base, timelineActiveScene: 123 as never }, state)).toThrow(
      "timelineActiveScene must be a string",
    );

    // Sparse without timeline or PERSONA_PROFILE -> Level 4 generic fallback
    const level4 = prepareChat({ ...base, sparse: true }, state);
    expect(level4.toolInput.prompt).toContain("A mirror selfie of this person");
    expect(level4.toolInput.prompt).toContain("natural everyday setting");
    releaseReferences(state.agents[0], level4.referenceToken);

    // Sparse without timeline, with PERSONA_PROFILE -> Level 3 priors
    fs.mkdirSync(path.join(root, "persona"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "persona", "PERSONA_PROFILE.md"),
      "# PERSONA_PROFILE\n\n## Identity\n- base_environment: 阳光小阳台\n\n## Soul\n- aesthetic_bias: 暖阳胶片\n\n## Appearance Tendencies\n- default_home_style: 米白家居服\n",
      "utf8",
    );
    const level3 = prepareChat({ ...base, sparse: true, sceneKind: "home" }, state);
    expect(level3.toolInput.prompt).toContain("阳光小阳台");
    expect(level3.toolInput.prompt).toContain("米白家居服");
    expect(level3.toolInput.prompt).toContain("aesthetic: 暖阳胶片");
    releaseReferences(state.agents[0], level3.referenceToken);

    // Structured timeline object passed directly
    const structured = prepareChat({ ...base, sparse: true, mode: "direct", timeline: timelineContext }, state);
    expect(structured.toolInput.prompt).toContain("A first-person front-camera POV selfie");
    expect(structured.toolInput.prompt).toContain("喝手冲咖啡看书 at 街角独立咖啡馆窗边");
    expect(structured.toolInput.prompt).toContain("aesthetic: 暖阳胶片");
    releaseReferences(state.agents[0], structured.referenceToken);

    // Her v3.0 full [TIMELINE_ACTIVE_SCENE] format with empty lighting/framing and parent_event
    const herFull = parseTimelineActiveScene(
      "[TIMELINE_ACTIVE_SCENE] event_id=evt-9 | location=西湖苏堤 | activity=散步 | appearance=浅色风衣 | emotion=舒畅 | time_of_day=afternoon | lighting= | framing= | parent_event=weekend_trip(mid) [/TIMELINE_ACTIVE_SCENE]",
    );
    expect(herFull).toEqual({
      selfie_ready: {
        location: "西湖苏堤",
        activity: "散步",
        appearance: "浅色风衣",
        emotion: "舒畅",
        time_of_day: "afternoon",
      },
    });
    expect(hasUsableTimelineVisualScene(herFull)).toBe(true);
  });
});
