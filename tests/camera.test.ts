import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { createSelfieTool, InputError, type CameraContext } from "../scripts/camera";
import { composeCameraRequest } from "../scripts/camera-composition";
import { withoutLocationMetadata } from "../scripts/reference-metadata";
import { photoScene } from "../scripts/photo-scene";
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

  it("F01 F02 F03 F05 F06 reads only the requested scene, delivers once, and never leaks private data", async () => {
    const read = vi.fn(async ({ mode }: { mode: string }) =>
      mode === "read_only" ? result(fitted, "past_point") : result({ ...fitted, internal_monologue: "PRIVATE", notes: "USER.md" }));
    const tool = createSelfieTool(host.api, ctx, agents, {}, read);
    const mirror = await tool.execute("m", { mode: "mirror", caption: "今天就这件。" });
    expect(mirror.details).toMatchObject({ ok: true, eventId: fitted.event_id,
      sourceReply: { text: "今天就这件。", mediaUrls: [path.join(workspace, "managed.png")],
        attachments: [{ type: "image", mimeType: "image/png" }] } });
    expect(read).toHaveBeenCalledExactlyOnceWith({ query: "现在", mode: "read_only_fast" });
    expect(host.generate).toHaveBeenCalledOnce();
    expect(host.save).toHaveBeenCalledOnce();
    const sent = host.generate.mock.calls[0][0];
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
    expect(read).toHaveBeenLastCalledWith({ query: "上次试橘色风衣", mode: "read_only" });
    expect(host.generate.mock.calls[3][0].prompt).toContain("橘色风衣");
    await tool.execute("now", {});
    expect(host.generate.mock.calls[4][0].prompt).toContain("灰色家居服");
    const count = read.mock.calls.length;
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
});
