import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { createSelfieTool, InputError, type CameraContext } from "../scripts/camera";
import { composeCameraRequest } from "../scripts/camera-composition";
import { withoutLocationMetadata } from "../scripts/reference-metadata";
import { photoScene } from "../scripts/photo-scene";
import { normalizeWorkspaceScope, registerSceneProvider } from "../scripts/scene-provider-protocol";
import { registerStellaSelfiePlugin } from "../scripts/native";
import spec from "../docs/tri-suite/scenarios.json";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
const { scenes, cities, publicPlaces } = spec.fixtures;
const fitted = { ...scenes.fitting, ...cities.shanghai, place: publicPlaces[0] };
const outside = { ...scenes.outdoor, ...cities.shanghai, place: publicPlaces[0] };
const home = { ...scenes.home, ...cities.shanghai };
const result = (scene: object, preset = "now") => ({ resolved: { ok: true, result: { consumption: {
  fact: { status: "present" }, query: { preset }, scene,
} } } });
const cameraHost = (workspace: string) => {
  const generate = vi.fn(async (_input: { prompt: string; inputImages: { buffer: Buffer }[]; modelOverride: string }) => ({
    provider: "google", model: _input.modelOverride.split("/")[1], ignoredOverrides: [],
    images: [{ buffer: png, mimeType: "image/png" }],
  }));
  const save = vi.fn(async () => ({ path: path.join(workspace, "managed.png") }));
  return { generate, save, api: {
    config: { agents: { defaults: { mediaModels: { image: { primary: "google/test" } } } },
      skills: { entries: { "stella-selfie": { config: { model: "offline/old" } } } } },
    runtime: {
      agent: { resolveAgentWorkspaceDir: () => workspace, resolveAgentDir: () => workspace },
      imageGeneration: {
        listProviders: () => [{ id: "google", models: ["test", "alternative"], capabilities: {
          edit: { enabled: true, maxInputImages: 1 }, geometry: { aspectRatios: ["3:4"], resolutions: ["2K"] },
        } }],
        generate,
      },
      channel: { media: { saveMediaBuffer: save } },
    },
  } };
};

describe("native private photo", () => {
  let workspace: string;
  let ctx: CameraContext;
  let host: ReturnType<typeof cameraHost>;
  const agents = () => ["main"];
  beforeEach(() => {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), "stella-camera-"));
    fs.mkdirSync(path.join(workspace, "assets"));
    fs.writeFileSync(path.join(workspace, "assets", "avatar.png"), png);
    fs.writeFileSync(path.join(workspace, "IDENTITY.md"), "- Avatar: assets/avatar.png");
    ctx = { sessionKey: "agent:main:main", agentId: "main", workspaceDir: workspace, senderIsOwner: true, messageChannel: "webchat" };
    host = cameraHost(workspace);
  });
  afterEach(() => fs.rmSync(workspace, { recursive: true, force: true }));

  it("checks the avatar before observing and keeps the timeline's light and actual clothing", async () => {
    const read = vi.fn(async () => result({ ...home, location: "健身房窗边", activity: "在跑步机上跑步",
      activity_mode: "exercise", appearance: "白色短袖T恤配运动裤", season: "winter",
      local_timestamp: "2026-12-30T05:30:00+08:00", time_of_day: "morning",
      lighting_hint: "soft natural window light" }));
    const tool = createSelfieTool(host.api, ctx, agents, {}, read);
    fs.writeFileSync(path.join(workspace, "IDENTITY.md"), "");
    const missing = await tool.execute("no-avatar", {});
    expect(missing.details).toMatchObject({ ok: false, code: "NO_VALID_REFERENCE", stage: "reference" });
    expect(missing.content[0]?.text).toMatch(/拍照准备失败.*Avatar/);
    expect(read).not.toHaveBeenCalled();
    fs.writeFileSync(path.join(workspace, "IDENTITY.md"), "- Avatar: assets/avatar.png");
    expect((await tool.execute("good", {})).details).toMatchObject({ ok: true });
    expect(read).toHaveBeenCalledTimes(1);
    const prompt = host.generate.mock.calls[0]![0].prompt;
    expect(prompt).toContain("短袖T恤");
    expect(prompt).toContain("自然光");
    expect(prompt).not.toMatch(/开衫|外套|天色已黑/);
    expect(prompt).toContain("跑步机");
  });

  it("preserves visible activity and objects from the synthetic designer scenario without copying raw text", async () => {
    const shot = await composeCameraRequest({}, async () => result({ ...home,
      location: "阁楼工作区", activity: "在暖光台灯下画服装草图，手边放着一杯温茶 PRIVATE",
      appearance: "柔软米白针织家居服", location_props: ["暖光台灯", "素描本", "铅笔", "温茶杯", "PRIVATE"],
      time_of_day: "night", daylight_phase: "dark", lighting_hint: "soft warm indoor lamp light", season: "winter",
    }));
    for (const cue of ["阁楼", "画服装草图", "米白针织家居服", "暖光台灯", "素描本", "铅笔", "温茶杯"]) {
      expect(shot.image.prompt).toContain(cue);
    }
    expect(shot.image.prompt).toContain("服装和背景以本次场景为准");
    expect(shot.image.prompt).not.toMatch(/PRIVATE|日光|外套/);
  });

  it("preserves separately colored layers and fabric texture from an observed work scene", async () => {
    const shot = await composeCameraRequest({ mode: "direct" }, async () => result({
      ...home, location: "阁楼工作区", activity: "对照尺寸表修剪牛皮纸样",
      appearance: "柔软米白针织家居服外搭深灰垂坠感羊毛开衫 PRIVATE",
    }));
    expect(shot.image.prompt).toContain("米白针织家居服，外搭深灰垂坠感羊毛开衫");
    expect(shot.image.prompt).toContain("视点就是前置摄像头本身");
    expect(shot.image.prompt).toMatch(/修剪牛皮纸样.*稍停/);
    expect(shot.image.prompt).not.toMatch(/单手持机|手持一部手机/);
    expect(shot.image.prompt).not.toContain("PRIVATE");
  });

  it("F01 F02 F03 F05 F06 reads only the requested scene, delivers once, and never leaks private data", async () => {
    const read = vi.fn(async ({ mode }: { mode: string }) =>
      mode === "read_only" ? result(fitted, "past_point") : result({ ...fitted, internal_monologue: "PRIVATE", notes: "USER.md" }));
    const tool = createSelfieTool(host.api, ctx, agents, {}, read);
    const mirror = await tool.execute("m", { mode: "mirror", caption: "今天就这件。" });
    expect(mirror.details).toMatchObject({ ok: true, eventId: fitted.event_id,
      sourceReply: { text: "今天就这件。", mediaUrls: [path.join(workspace, "managed.png")],
        attachments: [{ type: "image", mimeType: "image/png" }] } });
    expect(read).toHaveBeenCalledExactlyOnceWith(
      { query: "现在", mode: "read_only_fast" },
      expect.objectContaining({ toolCallId: "m", agentId: "main", sessionKey: ctx.sessionKey }),
    );
    expect(host.generate).toHaveBeenCalledOnce();
    expect(host.save).toHaveBeenCalledOnce();
    const sent = host.generate.mock.calls[0][0];
    expect(sent.prompt).toMatch(/落地镜.*脚下地面[\s\S]*头顶到双脚完整入画.*鞋底/);
    expect(sent.prompt).toContain("不出现镜外的手");
    expect(sent.inputImages).toEqual([{ buffer: png, mimeType: "image/png" }]);
    for (const cue of ["手机", "镜面", "橘色风衣", "米白针织衫", "暖白", "衣架", "试衣凳"]) expect(sent.prompt).toContain(cue);
    expect(sent.prompt).not.toMatch(/上海|前滩|CN-310000|今天就这件|USER.md|PRIVATE|INTJ/);
    const streetwear = "黑色短款立领夹克内搭白底细黑条纹长袖T恤，配炭灰色直筒牛仔裤和白色帆布板鞋，肩上挎一只米白色帆布托特包。";
    const layered = await composeCameraRequest({ mode: "mirror" }, async () =>
      result({ ...fitted, appearance: "橘色风衣，内搭" + streetwear }));
    expect(layered.image.prompt).toMatch(/橘色风衣，白底细黑条纹长袖T恤，炭灰色直筒牛仔裤/);
    expect(layered.image.prompt).not.toContain("夹克");
    const original = await composeCameraRequest({ mode: "direct" }, async () =>
      result({ ...outside, appearance: streetwear }));
    expect(original.image.prompt).toMatch(/黑色短款立领夹克.*白色帆布板鞋.*米白色帆布托特包/);
    const coat = await composeCameraRequest({ mode: "direct" }, async () =>
      result({ ...outside, appearance: "浅焦糖色灯芯绒短外套，内搭奶白色圆领棉T恤，棕色皮质平底鞋。" }));
    expect(coat.image.prompt).toMatch(/浅焦糖色灯芯绒短外套，奶白色圆领棉T恤，棕色皮质平底鞋/);
    const closer = await composeCameraRequest({ mode: "mirror", composition: "closer" }, read);
    expect(closer.image.prompt).toMatch(/靠近取景.*袖口/);
    expect(closer.image.prompt).toMatch(/只取一面镜子里的倒影.*一部手机/);
    expect(closer.image.prompt).toContain("只拍到腰以上");
    expect(closer.image.prompt).not.toMatch(/全身照|脚和头顶/);
    expect(closer.image.prompt).not.toContain("两三步远");
    expect(sent.prompt).not.toContain("腰以上");
    read.mockResolvedValue(result(outside));
    await tool.execute("outside", { mode: "direct", composition: "wider" });
    const direct = host.generate.mock.calls[1][0].prompt;
    expect(direct).toMatch(/前置自拍/);
    for (const cue of ["米白针织衫", "室外步行区", "前滩太古里", "上海"]) expect(direct).toContain(cue);
    expect(direct).not.toMatch(/风衣|镜中手机|试衣凳|自拍手/);
    const missing = await tool.execute("mirror", { mode: "mirror" });
    expect(missing.details).toMatchObject({ ok: false, code: "MIRROR_UNKNOWN" });
    expect(host.generate).toHaveBeenCalledTimes(2);
    await tool.execute("third", { mode: "third_person", composition: "full" });
    expect(host.generate.mock.calls[2][0].prompt).toMatch(/他人拍摄.*\n[\s\S]*全身/);
    read.mockResolvedValueOnce(result(fitted, "past_point")).mockResolvedValueOnce(result(home));
    await tool.execute("history", { mode: "mirror", intent: "history", historyQuery: "上次试橘色风衣" });
    expect(read).toHaveBeenLastCalledWith(
      { query: "上次试橘色风衣", mode: "read_only" },
      expect.objectContaining({ toolCallId: "history", agentId: "main", sessionKey: ctx.sessionKey }),
    );
    expect(host.generate.mock.calls[3][0].prompt).toContain("橘色风衣");
    await tool.execute("now", {});
    expect(host.generate.mock.calls[4][0].prompt).toContain("灰色家居服");
    const count = read.mock.calls.length;
    expect(tool.description).toContain("Never substitute another setting");
    const unsupported = await tool.execute("unsupported", { intent: "creative", setting: "月球" });
    expect(unsupported.details).toMatchObject({ ok: false, code: "INPUT_INVALID" });
    for (const city of ["京都", "漂浮幻灯城"]) {
      const r = await tool.execute("creative", { mode: "direct", intent: "creative", setting: "街边", city });
      expect(r.details.ok).toBe(city === "京都");
    }
    expect(host.generate.mock.calls[5][0].prompt).toContain("Kyoto, JP");
    expect(host.generate).toHaveBeenCalledTimes(6);
    expect(read.mock.calls.length).toBe(count);
  });

  it("F02 F04 preserves multi-level locations and rejects a stale or failed transition", async () => {
    const multi = "商场 · 女装店 · 试衣镜前";
    const scene = photoScene({ intent: "current", ...result({ ...fitted, location: "上海 · " + multi }) });
    expect(scene).toMatchObject({ visual: { location: multi } });
    await expect(composeCameraRequest({}, async () => ({ ...result(fitted), expectedEventId: "newer" }))).rejects.toThrow();
    const failed = createSelfieTool(host.api, ctx, agents, {}, async () => { throw new InputError("TRANSITION_FAILED", "未能试穿"); });
    expect((await failed.execute("x", {})).details).toMatchObject({ code: "TRANSITION_FAILED" });
    expect(host.generate).not.toHaveBeenCalled();
  });

  it("D01 D02 standalone shots have explicit settings, with new config only and exact geometry", async () => {
    for (const model of ["google/alternative", undefined]) {
      const tool = createSelfieTool(host.api, ctx, agents, { model });
      expect((await tool.execute("empty", { mode: "direct" })).details.ok).toBe(false);
      const request = { setting: "窗边", aspectRatio: "3:4", resolution: "2K" };
      expect((await tool.execute("ok", request)).details.ok).toBe(true);
      expect(host.generate).toHaveBeenLastCalledWith(expect.objectContaining({
        modelOverride: model ?? "google/test", aspectRatio: "3:4", resolution: "2K", autoProviderFallback: false, count: 1,
      }));
      for (const invalid of [{ aspectRatio: "4:3" }, { resolution: "4K" }, { setting: "假城大桥" }, { agentId: "other" }]) {
        expect((await tool.execute("bad", { ...request, ...invalid })).details.ok).toBe(false);
      }
    }
    expect(host.generate).toHaveBeenCalledTimes(2);
  });

  it("D04 blocks other audiences, missing avatars, provider and media failures without retries", async () => {
    const call = (extra: CameraContext = {}) => createSelfieTool(host.api, { ...ctx, ...extra }, agents, {}).execute("x", { setting: "公园" });
    for (const c of [{ senderIsOwner: false }, { agentId: "other" }, { sessionKey: "agent:main:channel:1" },
      { sandboxed: true }, { memoryAudience: { kind: "group" } }, { inputProvenance: { kind: "inter_session" } }]) {
      expect((await call(c)).details).toMatchObject({ ok: false, stage: "permission" });
    }
    fs.unlinkSync(path.join(workspace, "assets", "avatar.png"));
    expect((await call()).details).toMatchObject({ ok: false, stage: "reference" });
    expect(host.generate).not.toHaveBeenCalled();
    fs.writeFileSync(path.join(workspace, "assets", "avatar.png"), png);
    host.generate.mockRejectedValueOnce(new Error("PRIVATE_TOKEN"));
    const provider = await call();
    expect(provider.details).toMatchObject({ ok: false, stage: "generate" });
    expect(JSON.stringify(provider)).not.toContain("PRIVATE_TOKEN");
    host.save.mockRejectedValueOnce(new Error("disk"));
    expect((await call()).details).toMatchObject({ ok: false, stage: "save" });
    expect(host.generate).toHaveBeenCalledTimes(2);
    expect(host.save).toHaveBeenCalledOnce();
  });

  it("D04 strips location metadata from all three formats in memory", () => {
    const chunk = Buffer.concat([Buffer.from([0, 0, 0, 3]), Buffer.from("eXIfGPS"), Buffer.alloc(4)]);
    const sample = Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]);
    expect(withoutLocationMetadata(sample, "image/png")).toEqual(png);
    expect(sample.includes("GPS")).toBe(true);
    const jpeg = Buffer.from("ffd8ffe10005475053ffda00020102ffd9", "hex");
    expect(withoutLocationMetadata(jpeg, "image/jpeg").includes("GPS")).toBe(false);
    const webp = Buffer.from("524946462200000057454250565038580a0000000c000000000000000000455849460300000047505300", "hex");
    const stripped = withoutLocationMetadata(webp, "image/webp");
    expect(stripped.includes("GPS")).toBe(false);
    expect(stripped.readUInt32LE(4)).toBe(stripped.length - 8);
    expect(stripped[20]).toBe(0);
  });

  it("distinguishes a pre-dawn indoor or outdoor shot from night", async () => {
    const dawn = {
      ...home, time_of_day: "morning", daylight_phase: "dark", season: "winter", calendar_date: "2026-12-30",
      local_timestamp: "2026-12-30T05:30:00+08:00", location: "家中窗边", capture: { view: "interior", mirror: "unknown" },
      lighting_hint: "soft warm indoor lamp light with dark sky before dawn outside the window",
    };
    const early = await composeCameraRequest({ mode: "direct" }, async () => result(dawn));
    expect(early.image.prompt.match(/窗外天还没亮/g)).toHaveLength(1);
    expect(early.image.prompt).not.toMatch(/夜晚|已黑|阳光|落日/);
    const park = await composeCameraRequest({ mode: "direct" }, async () => result({
      ...dawn, location: "公园步道", capture: { view: "outdoor", mirror: "unknown" },
      location_props: ["长椅"], lighting_hint: "soft ambient street lighting before dawn",
    }));
    expect(park.image.prompt).toContain("室外柔和街灯，清晨户外，天还没亮");
    expect(park.image.prompt).not.toMatch(/窗外|夜晚|已黑|阳光/);
  });

  it("uses Her lighting, props and clothes, without inventing a garment or recomputing the season", async () => {
    const winterNightScene = {
      event_id: "evt-winter-night",
      location: "江苏省无锡市老城区一处带斜屋顶的采光阁楼，木质长桌靠窗摆放，室内划分出裁剪工作区和窗边小憩角。",
      activity: "在暖灯下放松下来",
      appearance: "宽松柔软的水洗棉T恤或旧亚麻衬衫配阔腿棉裤，袖口常随意卷到小臂",
      time_of_day: "night", daylight_phase: "dark",
      local_timestamp: "2026-12-29T20:36:25+08:00",
      calendar_date: "2026-12-29",
      timezone: "Asia/Shanghai",
      season: "winter",
      lighting_hint: "soft warm indoor lamp light with dark night outside the window",
      location_props: ["desk", "notebook", "window frame"],
      capture: { view: "interior", mirror: "unknown" },
    };
    const shot = await composeCameraRequest(
      { mode: "direct" },
      async () => result(winterNightScene),
      "偏爱明亮自然光与带有岁月温度的手工质感，常搭配一抹明快暖色",
    );
    const prompt = shot.image.prompt;
    expect(prompt).toContain("夜晚室内");
    expect(prompt.match(/窗外天色已黑/g)).toHaveLength(1);
    expect(prompt).toContain("柔和暖色室内灯光");
    expect(prompt).toContain("冬季室内氛围");
    expect(prompt).toContain("书桌");
    expect(prompt).toContain("笔记本");
    expect(prompt).toContain("窗框");
    expect(prompt).toContain("棉T恤");
    expect(prompt).not.toContain("开衫");
    expect(prompt).not.toMatch(/夕阳|日光|明快/);
    expect(prompt).not.toMatch(/棉T恤.*亚麻衬衫/);

    // Winter outdoor night scene
    const outdoorNight = await composeCameraRequest(
      { mode: "direct" },
      async () => result({
        ...outside,
        local_timestamp: "2026-12-29T20:45:00+08:00",
        season: "winter",
        lighting_hint: "soft ambient street lighting at night",
        appearance: "短袖T恤配牛仔裤",
      }),
    );
    expect(outdoorNight.image.prompt).toContain("室外柔和街灯");
    expect(outdoorNight.image.prompt).toContain("冬季户外氛围");
    expect(outdoorNight.image.prompt).not.toContain("外套");

    // The producer owns the season even for a legacy view with no season field.
    const sydneySummer = await composeCameraRequest(
      { mode: "direct" },
      async () => result({
        event_id: "evt-sydney",
        location: "窗边客厅",
        activity: "看书",
        appearance: "水洗棉T恤配牛仔裤",
        local_timestamp: "2026-12-29T14:00:00+11:00",
        timezone: "Australia/Sydney",
        lighting_hint: "soft natural window light",
        capture: { view: "interior", mirror: "unknown" },
      }),
      "明快自然",
    );
    expect(sydneySummer.image.prompt).toContain("柔和窗边自然光");
    expect(sydneySummer.image.prompt).toContain("色调明快、自然");
    expect(sydneySummer.image.prompt).not.toContain("冬季");
    expect(sydneySummer.image.prompt).not.toContain("针织开衫");
  });

  it("preserves VISUAL_MISSING, follows the observation light, and respects extended outfits", async () => {
    await expect(
      composeCameraRequest(
        { mode: "direct" },
        async () => result({
          event_id: "evt-unknown-loc",
          location: "某处神秘未知空间",
          activity: "休息",
          appearance: "米白针织衫",
          local_timestamp: "2026-12-29T20:30:00+08:00",
          season: "winter",
          capture: { view: "interior", mirror: "unknown" },
        }),
      ),
    ).rejects.toMatchObject({ code: "VISUAL_MISSING" });

    // Macro/active scene started at 15:00 but observed at 19:30 in winter -> night indoor lighting
    const observedAtNight = await composeCameraRequest(
      { mode: "direct" },
      async () => result({
        event_id: "evt-macro-cross-sunset",
        location: "家中客厅窗边",
        activity: "看书",
        appearance: "米白针织衫",
        local_timestamp: "2026-12-29T15:00:00+08:00",
        observed_timestamp: "2026-12-29T19:30:00+08:00", daylight_phase: "dark",
        season: "winter",
        lighting_hint: "soft natural window light",
        capture: { view: "interior", mirror: "unknown" },
      }),
    );
    expect(observedAtNight.image.prompt).toContain("夜晚室内");
    expect(observedAtNight.image.prompt).toContain("窗外天色已黑");
    expect(observedAtNight.image.prompt).not.toMatch(/自然光|日光/);

    // History shot without observed_timestamp keeps historical afternoon daylight
    const historyAfternoon = await composeCameraRequest(
      { mode: "direct", intent: "history", historyQuery: "下午看书" },
      async () => result({
        event_id: "evt-macro-cross-sunset",
        location: "家中客厅窗边",
        activity: "看书",
        appearance: "米白针织衫",
        local_timestamp: "2026-12-29T15:00:00+08:00",
        season: "winter",
        lighting_hint: "soft natural window light",
        capture: { view: "interior", mirror: "unknown" },
      }, "past_point"),
    );
    expect(historyAfternoon.image.prompt).toContain("柔和窗边自然光");
    expect(historyAfternoon.image.prompt).not.toContain("夜晚室内");

    // Preserve the provided dress even indoors in December.
    const extendedAlt = await composeCameraRequest(
      { mode: "direct" },
      async () => result({
        event_id: "evt-alt-extended",
        location: "书房",
        activity: "画图",
        appearance: "一件水洗棉T恤或者一件旧亚麻衬衫配阔腿棉裤",
        local_timestamp: "2026-12-29T20:00:00+08:00",
        season: "winter",
        capture: { view: "interior", mirror: "unknown" },
      }),
    );
    expect(extendedAlt.image.prompt).not.toMatch(/棉T恤.*亚麻衬衫/);

    const winterSundress = await composeCameraRequest(
      { mode: "direct" },
      async () => result({
        event_id: "evt-winter-dress",
        location: "家中客厅",
        activity: "聊天",
        appearance: "白色棉质连衣裙",
        local_timestamp: "2026-12-29T20:00:00+08:00",
        season: "winter",
        capture: { view: "interior", mirror: "unknown" },
      }),
    );
    expect(winterSundress.image.prompt).toContain("连衣裙");
    expect(winterSundress.image.prompt).not.toMatch(/开衫|夜晚|冬装/);
  });

  it("uses one v2 invocation, revisits the last successful frame only in its session, and never retries via v1", async () => {
    let factory!: (context: CameraContext) => ReturnType<typeof createSelfieTool<Record<string, unknown>>>;
    registerStellaSelfiePlugin({ ...host.api, registerTool(register) { factory = register; } }, { listAgentIds: agents });
    const observedAt = "2026-12-25T17:45:00+08:00";
    const scene = { ...fitted, observed_timestamp: observedAt };
    const legacy = vi.fn(async () => ({ ok: true as const, ...result(home) }));
    const readScene = vi.fn(async () => ({ ok: true as const, ...result(scene, "past_point") }));
    const observeCurrent = vi.fn(async () => ({ ok: true as const, ...result(scene) }));
    const revisitScene = vi.fn(async () => ({ ok: true as const, ...result(scene, "past_point") }));
    const scope = { pluginId: "stella-timeline-plugin", matchesScope: () => true };
    const offNew = registerSceneProvider({ ...scope, version: 2, readScene, observeCurrent, revisitScene });
    const offOld = registerSceneProvider({ ...scope, version: 1, readScene: legacy });
    try {
      const tool = factory({ ...ctx, runId: "first" });
      const shot = await tool.execute("one", { mode: "direct", caption: "照片" });
      expect(shot.details.ok).toBe(true);
      expect(observeCurrent).toHaveBeenCalledExactlyOnceWith({
        agentId: "main", sessionKey: ctx.sessionKey, workspaceDir: fs.realpathSync(workspace),
        toolCallId: "one", runId: "first", signal: undefined,
      });
      observeCurrent.mockRejectedValueOnce(new InputError("SCENE_UNAVAILABLE", "unavailable"));
      expect((await tool.execute("failed", {})).details.ok).toBe(false);
      const retake = { intent: "previous", composition: "closer" };
      expect((await factory({ ...ctx, sessionKey: "agent:main:direct:other" }).execute("other", retake)).details.ok).toBe(false);
      expect(host.generate).toHaveBeenCalledTimes(1);
      expect((await factory({ ...ctx, runId: "second" }).execute("two", retake)).details.ok).toBe(true);
      expect(revisitScene).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        reference: { eventId: fitted.event_id, observedAt }, toolCallId: "two",
      }));
      expect((await tool.execute("past", { intent: "history", historyQuery: "风衣" })).details.ok).toBe(true);
      expect((await tool.execute("art", { intent: "creative", setting: "公园" })).details.ok).toBe(true);
      expect((await tool.execute("lost", retake)).details.ok).toBe(false);
      expect(readScene).toHaveBeenCalledTimes(1);
      expect(observeCurrent).toHaveBeenCalledTimes(2);
      expect(legacy).not.toHaveBeenCalled();
    } finally {
      offNew();
      offOld();
    }
  });

  it("discovers SceneProvider v1 dynamically regardless of load order and falls back to standalone after dispose", async () => {
    const scopeKey = normalizeWorkspaceScope(workspace);
    const registered: Array<(c: CameraContext) => ReturnType<typeof createSelfieTool<Record<string, unknown>>>> = [];
    const pluginApi = {
      config: { agents: { defaults: { mediaModels: { image: { primary: "google/test" } } } } },
      runtime: host.api.runtime,
      registerTool(factory: (c: CameraContext) => ReturnType<typeof createSelfieTool<Record<string, unknown>>>) {
        registered.push(factory);
      },
    };
    registerStellaSelfiePlugin(pluginApi, { listAgentIds: agents });
    expect(registered).toHaveLength(1);

    // 1. No provider yet -> standalone mode rejects current-scene requests without setting
    const standaloneTool = registered[0]!(ctx);
    expect(standaloneTool.description).toContain("Standalone mode");
    expect(standaloneTool.description).not.toContain("empty timeline");
    expect((await standaloneTool.execute("tc-standalone", { mode: "direct" })).details).toMatchObject({ ok: false });

    // 2. Register SceneProvider AFTER native.register() -> automatic linked mode + toolCallId forwarded
    const seenRequests: Array<{ toolCallId: string; runId?: string; agentId: string; sessionKey: string }> = [];
    const dispose = registerSceneProvider({
      version: 1,
      pluginId: "stella-timeline-plugin",
      matchesScope: (ws, id) => ws === scopeKey && id === "main",
      async readScene(req) {
        seenRequests.push({ toolCallId: req.toolCallId, runId: req.runId, agentId: req.agentId, sessionKey: req.sessionKey });
        if (req.toolCallId === "tc-fail") {
          return { ok: false, code: "TRANSITION_FAILED", message: "现场变更失败，未拍摄。" };
        }
        return { ok: true, resolved: result(fitted).resolved };
      },
    });
    try {
      const linkedCtx = { ...ctx, runId: "run-42" };
      const linkedTool = registered[0]!(linkedCtx);
      expect(linkedTool.description).toContain("Linked timeline mode");
      expect(linkedTool.description).toContain("call this tool directly even on an empty timeline");
      const ok = await linkedTool.execute("tc-123", { mode: "mirror" });
      expect(ok.details).toMatchObject({ ok: true, eventId: fitted.event_id });
      expect(seenRequests[0]).toEqual({ toolCallId: "tc-123", runId: "run-42", agentId: "main", sessionKey: ctx.sessionKey });

      const failed = await linkedTool.execute("tc-fail", { mode: "mirror" });
      expect(failed.details).toMatchObject({ ok: false, code: "TRANSITION_FAILED" });
    } finally {
      dispose();
    }

    // 3. After provider dispose() -> cleanly reverts to standalone mode
    const afterDispose = registered[0]!(ctx);
    expect(afterDispose.description).toContain("Standalone mode");
  });
});
