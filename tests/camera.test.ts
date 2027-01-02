import * as fs from "node:fs";
import * as images from "../scripts/images";
import * as path from "node:path";
import * as os from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCamera, type CameraHost } from "../scripts/camera";
import { registerStellaSelfiePlugin } from "../scripts/native";
import { PUBLISHED_SCENES, type CameraContext, type PublishedSceneSource, type Scene } from "../scripts/scene-provider-protocol";
import { checkedImageBytes } from "../scripts/reference-metadata";

import { jpeg, png, pngWithGps, testMedia, webp } from "./image-fixtures";
const original = {
  event_id: "e1", timestamp: "2026-12-29T07:15:00.000Z", observed_at: "2026-12-29T07:15:31.000Z",
  activity: "窗边给彩色纽扣分盒", timezone: "Asia/Tokyo",
};
const chat = { agentId: "demo", sessionKey: "agent:demo:main", sessionId: "s1", senderIsOwner: true };
const creative = { source: "creative", prompt: "  City: Tomorrow\n穿螺旋纸衣的慢快门人像，保留雨窗反光。  " };
const current = { source: "current", scene_ref: "one.now", prompt: "Gros plan sur son visage." };
const okImage = {
  provider: "google", model: "gemini-nano-banana-3", images: [{ buffer: png, mimeType: "image/png" }], ignoredOverrides: [],
};
const listAgentIds = () => ["demo"];
const registry = new Map<string, PublishedSceneSource>();
const root = globalThis as Record<symbol, unknown>;

function delayedPhoto() {
  let resolve!: (image: typeof okImage) => void;
  const promise = new Promise<typeof okImage>(done => { resolve = done; });
  return { promise, resolve };
}

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stella-photo-"));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.writeFileSync(path.join(dir, "IDENTITY.md"), "Avatar: assets/face.png\n");
  const avatar = path.join(dir, "assets", "face.png");
  fs.writeFileSync(avatar, png);
  const config = { model: "google/gemini-nano-banana-3" };
  const save = vi.fn<CameraHost["runtime"]["channel"]["media"]["saveMediaBuffer"]>().mockResolvedValue({ path: "outbound/1.png" });
  const generate = vi.fn<CameraHost["runtime"]["imageGeneration"]["generate"]>().mockResolvedValue(okImage);
  const host: CameraHost = {
    config: {},
    runtime: {
      media: testMedia(),
      agent: { resolveAgentWorkspaceDir: () => dir, resolveAgentDir: () => path.join(dir, "auth") },
      channel: { media: { saveMediaBuffer: save } },
      imageGeneration: { generate, listProviders: () => [{
        id: "google", models: ["gemini-nano-banana-3", "other"],
        capabilities: { edit: { enabled: true, maxInputImages: 5, supportsResolution: true, supportsAspectRatio: true } },
      }] },
    },
  };
  const camera = createCamera(host, { listAgentIds, camera: config });
  const ctx: CameraContext = {
    ...chat, runId: "run-a", workspaceDir: dir, messageChannel: "webchat", requesterSenderId: "demo-owner",
    assertInvocationCurrent() {}, assertInputCommitAllowed() {}, inputProvenance: { kind: "external_user" },
  };
  let call = 0;
  async function invoke(params: unknown, patch: Partial<CameraContext> = {}, signal?: AbortSignal) {
    const tool = camera.tool({ ...ctx, ...patch });
    if (tool) return tool.execute("call-" + ++call, params, signal);
    return { details: { ok: false, code: "HIDDEN", sourceReply: undefined, candidates: undefined, photo: undefined }, content: [] };
  }
  const previous = (runId = "lookup") => invoke({ source: "previous" }, { runId });
  return { dir, avatar, host, ctx, save, generate, camera, config, invoke, previous };
}

type ScenePatch = Partial<Scene> & { private?: string };
function source(changes: ScenePatch = {}) {
  const scene = { ...original, ...changes };
  const resolvePublished = vi.fn<PublishedSceneSource["resolvePublished"]>(async (ref, scope) => {
    if (!scope.runId || scope.sender !== "demo-owner" || ref === "one.stale") return { ok: false, code: "expired" };
    return { ok: true, kind: ref === "one.past" ? "history" : "current", scene: { ...scene } };
  });
  registry.set("one", { readTool: "witness_view", resolvePublished });
  return { scene, resolvePublished };
}

describe("private camera", () => {
  let app: ReturnType<typeof fixture>;
  beforeEach(() => {
    root[PUBLISHED_SCENES] = registry;
    app = fixture();
  });
  afterEach(() => {
    app.camera.dispose();
    registry.clear();
    delete root[PUBLISHED_SCENES];
    vi.restoreAllMocks();
    fs.rmSync(app.dir, { recursive: true, force: true });
  });


  it("registers a single direct tool with no command or extra chat access", () => {
    const registerTool = vi.fn(), registerCommand = vi.fn();
    registerStellaSelfiePlugin({ ...app.host, registerTool, registerCommand } as Parameters<typeof registerStellaSelfiePlugin>[0], { listAgentIds });
    expect(registerTool).toHaveBeenCalledTimes(1);
    const [factory, opts] = registerTool.mock.calls[0];
    expect(factory.contextVersion).toBe(2);
    expect(opts.name).toBe("stella_selfie");
    const before = factory.create(app.ctx);
    source();
    expect(factory.create({}).description).toBe(before.description);
    expect(before).toMatchObject({ catalogMode: "direct-only", canDeliverSourceReply: true });
    expect(registerCommand).not.toHaveBeenCalled();
    expect(factory.create({ ...app.ctx, senderIsOwner: false })).toBeNull();
    expect(factory.create({ ...app.ctx, workspaceDir: os.tmpdir() })).toBeNull();
    expect(factory.create({ ...app.ctx, sessionKey: "agent:demo:dashboard:af-90" })).toBeTruthy();
    expect(before.parameters.required).toEqual(["source"]);
    expect(before.parameters.additionalProperties).toBe(false);
  });

  it.each([{ senderIsOwner: false }, { senderIsOwner: undefined }, { messageChannel: "public" }, { runId: undefined },
    { sessionKey: "agent:demo:group:shared" }, { workspaceDir: undefined }, { agentId: "other" }, { agentId: "" },
    { memoryAudience: { kind: "public" } }, { backgroundRun: {} }, { sandboxed: true }, { memoryFlush: {} },
    { inputProvenance: { kind: "internal" } }, { assertInvocationCurrent: undefined },
    { inputProvenance: { kind: "external_user", jobId: "job" } },
    { inputProvenance: { kind: "external_user", sourceSessionKey: "agent:demo:other" } },
    { deliveryContext: { channel: "other" } }, { deliveryContext: { threadId: 0 } },
    { deliveryContext: { to: "somebody-else" } }, { deliveryContext: { accountId: "other" } },
    { deliveryContext: { deliveryIntent: { id: "out", kind: "outbound_queue" } } },
  ])("requires the original private owner before even reading scene %#", async context => {
    const { resolvePublished } = source();
    expect((await app.invoke(current, context)).details.ok).toBe(false);
    expect(resolvePublished).not.toHaveBeenCalled();
    expect(app.generate).not.toHaveBeenCalled();
  });

  it.each([
    { intent: "creative", prompt: "former free preview" }, { setting: "cafe", composition: "closer" },
    { ...creative, mode: "direct" }, { ...creative, intent: "creative" },
    { ...current, request_id: "old-confirmation" }, { ...current, historyQuery: "x" },
    { source: "current", scene_ref: "one.now", request_id: "abc" },
  ])("does not convert retired input to a paid operation %#", async request => {
    const read = vi.spyOn(images, "readReferenceImage");
    const { resolvePublished } = source();
    expect((await app.invoke(request)).details.ok).toBe(false);
    expect(read).not.toHaveBeenCalled();
    expect(resolvePublished).not.toHaveBeenCalled();
    expect(app.generate).not.toHaveBeenCalled();
  });

  it.each(["standalone", "broken", "linked"])("passes the author's exact creative text with %s sources", async state => {
    const { resolvePublished } = source();
    if (state === "standalone") registry.clear();
    if (state === "broken") root[PUBLISHED_SCENES] = { invalid: true };
    fs.mkdirSync(path.join(app.dir, "persona"));
    fs.writeFileSync(path.join(app.dir, "persona", "PERSONA_PROFILE.md"), "PRIVATE_PERSONA");
    const reply = await app.invoke({ ...creative, caption: "一张窗边照", aspectRatio: "3:4" }, {
      assertInputCommitAllowed() { throw Error("No uploads"); },
    });
    expect(reply.details).toMatchObject({ ok: true, photo: "handed_off", sourceReply: {
      text: "一张窗边照", mediaUrls: ["outbound/1.png"], attachments: [{ type: "image", mimeType: "image/png" }],
    } });
    expect(JSON.stringify(reply.content)).not.toContain("outbound");
    expect(app.generate).toHaveBeenCalledTimes(1);
    expect(app.generate.mock.calls[0][0]).toMatchObject({ count: 1, prompt: creative.prompt, aspectRatio: "3:4", resolution: "2K",
      modelOverride: "google/gemini-nano-banana-3", autoProviderFallback: false });
    expect(resolvePublished).not.toHaveBeenCalled();
    expect(app.save).toHaveBeenCalledTimes(1);
    expect((await app.previous()).details.candidates).toEqual([
      { type: "creative", status: "handed_off", intended: "一张窗边照" },
    ]);
  });

  it("keeps full-length creative text out of receipts and uses only the first metadata-cleaned bytes", async () => {
    const prompt = "🧵".repeat(1600);
    fs.writeFileSync(app.avatar, pngWithGps);
    const read = vi.spyOn(images, "readReferenceImage");
    vi.spyOn(app.host.runtime.media, "resizeToJpeg").mockImplementationOnce(async () => {
      fs.writeFileSync(app.avatar, "file changed");
      return jpeg;
    });
    const reply = await app.invoke({ source: "creative", prompt });
    expect(reply.details.code).toBe("handed_off");
    expect(app.generate.mock.calls[0][0].prompt).toBe(prompt);
    expect(app.generate.mock.calls[0][0].inputImages[0].buffer).toEqual(png);
    expect(read).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(await app.previous())).not.toMatch(/🧵|face\.png|outbound/);
  });

  it("does not open a disabled reference or expose reference paths", async () => {
    const file = path.join(app.dir, "IDENTITY.md");
    const disabled = "<!-- disabled\nAvatar: assets/face.png\nAvatarsDir: assets\n-->\n";
    fs.writeFileSync(file, disabled);
    const read = vi.spyOn(images, "readReferenceImage");
    expect((await app.invoke(creative)).details.code).toBe("NO_VALID_REFERENCE");
    expect(read).not.toHaveBeenCalled();
    expect(app.generate).not.toHaveBeenCalled();
    fs.copyFileSync(app.avatar, path.join(app.dir, "assets", "chosen.png"));
    fs.writeFileSync(file, disabled + "- Avatar: assets/chosen.png");
    const result = await app.invoke(creative);
    expect(result.details.code).toBe("handed_off");
    expect(JSON.stringify(result)).not.toMatch(/chosen\.png|face\.png/);
    expect(result.content[0].text).not.toContain(app.dir);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("rejects header-only references, rejects broken output and allows fixing a pre-submit failure", async () => {
    const damaged = Buffer.from("ffd8ffd9", "hex");
    fs.writeFileSync(app.avatar, damaged);
    expect((await app.invoke(creative)).details.code).toBe("NO_VALID_REFERENCE");
    expect(app.generate).not.toHaveBeenCalled();
    fs.writeFileSync(app.avatar, png);
    app.generate.mockResolvedValueOnce({ ...okImage, images: [{ buffer: damaged, mimeType: "image/jpeg" }] });
    expect((await app.invoke(creative)).details.photo).toBe("unusable");
    await app.invoke(creative);
    expect(app.generate).toHaveBeenCalledTimes(1);
    expect(app.save).not.toHaveBeenCalled();
  });

  it.each(["model", "save", "generate"])("requires %s capability before any submission", async missing => {
    if (missing === "model") app.config.model = "absent/model";
    if (missing === "save") Reflect.deleteProperty(app.host.runtime.channel.media, "saveMediaBuffer");
    if (missing === "generate") Reflect.deleteProperty(app.host.runtime.imageGeneration, "generate");
    expect((await app.invoke(creative)).details.ok).toBe(false);
    expect(app.generate).not.toHaveBeenCalled();
  });

  it.each([
    ["timeout", "unknown", "结果未知"], ["invalid", "unusable", "未通过校验"],
    ["save", "generated_not_delivered", "已生成"],
  ])("returns a safe notice after %s and never repeats generation", async (fault, phase, hint) => {
    source();
    if (fault === "timeout") app.generate.mockRejectedValueOnce(new Error("private-provider-details"));
    if (fault === "invalid") app.generate.mockResolvedValueOnce({ ...okImage, images: [] });
    if (fault === "save") app.save.mockRejectedValueOnce(new Error("private-save-path"));
    const reply = await app.invoke(current);
    expect(reply.details).toMatchObject({ ok: true, photo: phase, sourceReply: { text: expect.stringContaining(hint) } });
    expect(reply.content[0].text).toContain("可能已收费");
    expect(JSON.stringify(reply)).not.toContain("private-");
    expect((await app.previous()).details).toMatchObject({ latest: phase, candidates: [] });
    expect((await app.invoke(creative)).details.photo).toBe(phase);
    expect(app.generate).toHaveBeenCalledTimes(1);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1_800_001);
    expect((await app.previous()).details).not.toHaveProperty("latest", phase);
  });

  it("counts one submission across racing calls and permits a new run, even with the same idea", async () => {
    source();
    const results = await Promise.all([app.invoke(current), app.invoke(current), app.invoke(creative)]);
    expect(app.generate).toHaveBeenCalledTimes(1);
    expect(app.save).toHaveBeenCalledTimes(1);
    expect(results.filter(r => r.details.sourceReply && "mediaUrls" in r.details.sourceReply)).toHaveLength(1);
    expect((await app.invoke(creative)).details.sourceReply).not.toHaveProperty("mediaUrls");
    await app.invoke(creative, { runId: "second" });
    expect(app.generate).toHaveBeenCalledTimes(2);
  });

  it("protects in-flight submission while saved outcomes have their normal TTL", async () => {
    const pending = delayedPhoto();
    app.generate.mockImplementationOnce(() => pending.promise);
    const first = app.invoke(creative);
    await vi.waitFor(() => expect(app.generate).toHaveBeenCalledOnce());
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1_800_010);
    expect((await app.invoke(creative)).details.photo).toBe("submitted");
    pending.resolve(okImage);
    expect((await first).details.photo).toBe("handed_off");
    expect(app.generate).toHaveBeenCalledOnce();
  });

  it("validates observation after local decode, and never appends private or unrelated facts", async () => {
    const { resolvePublished } = source({ private: "DO_NOT_SEND", city: "Paris", appearance: "SECRET_DETAILS" });
    const decode = vi.spyOn(app.host.runtime.media, "resizeToJpeg");
    const reply = await app.invoke(current);
    expect(reply.details.photo).toBe("handed_off");
    expect(resolvePublished).toHaveBeenCalledOnce();
    expect(resolvePublished.mock.invocationCallOrder[0]).toBeGreaterThan(decode.mock.invocationCallOrder[0]);
    expect(app.generate.mock.calls[0][0].prompt).toBe(current.prompt);
    const prior = await app.previous();
    expect(JSON.stringify(prior)).not.toMatch(/PRIVATE|DO_NOT_SEND|Paris|SECRET_DETAILS|digest|instance|one\.now|outbound|彩色纽扣/);
    expect(prior.details.sourceReply).toBeUndefined();
    expect(prior.details.candidates?.[0].observation).toEqual({
      source: "one", eventId: "e1", observedAt: original.observed_at, available: true, readTool: "witness_view",
    });
  });

  it.each(["new", "expired", "unloaded", "cancelled", "rebound", "owner", "dispose"])(
    "does not pay if state changed while preparing references (%s)", async change => {
      const { resolvePublished } = source();
      const ctrl = new AbortController();
      let valid = true;
      vi.spyOn(app.host.runtime.media, "resizeToJpeg").mockImplementationOnce(async () => {
        if (change === "new") source();
        if (change === "expired") resolvePublished.mockResolvedValueOnce({ ok: false, code: "expired" });
        if (change === "unloaded") registry.clear();
        if (change === "cancelled") ctrl.abort();
        if (change === "owner") valid = false;
        if (change === "rebound") app.host.runtime.agent.resolveAgentWorkspaceDir = () => os.tmpdir();
        if (change === "dispose") app.camera.dispose();
        return jpeg;
      });
      const reply = await app.invoke(current, {
        assertInvocationCurrent() { if (!valid) throw Error("not current"); },
      }, ctrl.signal);
      expect(reply.details.ok).toBe(false);
      expect(app.generate).not.toHaveBeenCalled();
    });

  it("bounds a stalled provider and aborts a pending lookup without submitting", async () => {
    const { resolvePublished } = source();
    resolvePublished.mockImplementation(() => new Promise(() => {}));
    const ctrl = new AbortController();
    const running = app.invoke(current, {}, ctrl.signal);
    await vi.waitFor(() => expect(resolvePublished).toHaveBeenCalledOnce());
    ctrl.abort();
    expect((await running).details.ok).toBe(false);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const timed = app.invoke(current);
      await vi.waitFor(() => expect(resolvePublished).toHaveBeenCalledTimes(2));
      await vi.advanceTimersByTimeAsync(5_100);
      expect((await timed).details.ok).toBe(false);
    } finally { vi.useRealTimers(); }
    expect(app.generate).not.toHaveBeenCalled();
  });

  it("validates the exact provider and owner again after the final source await", async () => {
    const { resolvePublished } = source();
    resolvePublished.mockImplementationOnce(async () => {
      source();
      return { ok: true, kind: "current", scene: original };
    });
    expect((await app.invoke(current)).details.ok).toBe(false);
    expect(app.generate).not.toHaveBeenCalled();
  });

  it("requires a known mirror only if the observed composition relies on one", async () => {
    const { scene } = source();
    expect((await app.invoke({ ...current, requiresMirror: true })).details.code).toBe("MIRROR_UNVERIFIED");
    expect((await app.invoke({ ...current, scene_ref: "one.past" })).details.ok).toBe(false);
    expect((await app.invoke({ ...current, source: "history" })).details.ok).toBe(false);
    expect(app.generate).not.toHaveBeenCalled();
    scene.mirror = "available";
    expect((await app.invoke({ ...current, requiresMirror: true })).details.photo).toBe("handed_off");
  });

  it("bounds auxiliary lookup text without losing a wide creative shot or changing the caption", async () => {
    const clue = "wide shot in sunlit workshop, navy knit cap, blue work jacket, wooden model sailboat and full workbench";
    const caption = "🎨".repeat(108);
    for (const [runId, hint] of [["wide", clue], ["unicode", caption], ["fallback", "MEDIA:local.jpg"]]) {
      const result = await app.invoke({ ...creative, clue: hint, caption, requiresMirror: false }, { runId });
      expect(result.details.photo).toBe("handed_off");
      expect(result.details.sourceReply?.text).toBe(caption);
      const saved = (await app.previous()).details.candidates?.[0]?.intended;
      expect(saved).toEqual(runId === "wide" ? clue.slice(0, 100) : "🎨".repeat(100));
    }
    expect(app.generate.mock.calls.map(([request]) => request.prompt)).toEqual(Array(3).fill(creative.prompt));
    await app.invoke({ ...creative, caption: "MEDIA:local.jpg" }, { runId: "unsafe" });
    expect(app.generate).toHaveBeenCalledTimes(3);
  });

  it("locates an earlier exact observation for free after two unknown handoffs and a creative shot", async () => {
    const { scene } = source();
    await app.invoke({ ...current, clue: "窗边" });
    scene.event_id = "e2";
    await app.invoke({ ...current, caption: "街边" }, { runId: "b" });
    await app.invoke({ ...creative, caption: "虚构的塔" }, { runId: "c" });
    const first = await app.previous();
    expect(first.details.candidates).toMatchObject([
      { type: "creative", intended: "虚构的塔" },
      { type: "observed", intended: "街边", observation: { eventId: "e2" } },
      { type: "observed", intended: "窗边", observation: { eventId: "e1" } },
    ]);
    expect(first.details.candidates?.[0]).not.toHaveProperty("observation");
    expect((await app.previous("clarification")).details).toEqual(first.details);
    for (const override of [{ sessionId: "other" }, { requesterSenderId: "another" }, { agentAccountId: "guest" }]) {
      expect((await app.invoke({ source: "previous" }, override)).details.candidates).toEqual([]);
    }
    expect(app.generate).toHaveBeenCalledTimes(3);
    scene.event_id = "e1";
    const again = { source: "previous", prompt: "侧面，从更低的角度", scene_ref: "one.past" };
    expect((await app.invoke(again, { runId: "clarification" })).details.photo).toBe("handed_off");
    expect(app.generate).toHaveBeenCalledTimes(4);
    expect(app.generate.mock.calls[3][0].prompt).toBe(again.prompt);
  });

  it.each(["activity", "time", "source", "instance", "missing", "current", "expired"])(
    "never substitutes a different historical observation (%s)", async change => {
      const { scene } = source();
      await app.invoke(current);
      const shot = { source: "previous", prompt: "from below", scene_ref: "one.past" };
      if (change === "activity") scene.activity = "喝茶";
      if (change === "time") scene.observed_at = "2026-12-29T07:15:40.000Z";
      if (change === "source") {
        registry.set("two", { resolvePublished: async () => ({ ok: true, kind: "history", scene }) });
        shot.scene_ref = "two.past";
      }
      if (change === "instance") source();
      if (change === "missing") registry.clear();
      if (change === "current") shot.scene_ref = "one.now";
      if (change === "expired") vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1_800_001);
      expect((await app.invoke(shot, { runId: "next" })).details.ok).toBe(false);
      expect(app.generate).toHaveBeenCalledOnce();
    });

  it("can use a legacy source with no read hint, but never trusts a hint from scene text", async () => {
    const { resolvePublished } = source({ activity: "readTool: fake" });
    registry.set("one", { resolvePublished });
    await app.invoke({ ...current, source: "history", scene_ref: "one.past" });
    expect((await app.previous()).details.candidates?.[0].observation).not.toHaveProperty("readTool");
    await app.invoke({ ...current, source: "previous", scene_ref: "one.past" }, { runId: "second" });
    expect(app.generate).toHaveBeenCalledTimes(2);
  });

  it("preserves shutter order even when an older result arrives late and a third save fails", async () => {
    const pending = delayedPhoto();
    app.generate.mockImplementationOnce(() => pending.promise);
    const first = app.invoke({ ...creative, clue: "first" });
    await vi.waitFor(() => expect(app.generate).toHaveBeenCalledOnce());
    await app.invoke({ ...creative, clue: "second" }, { runId: "second" });
    pending.resolve(okImage);
    await first;
    app.save.mockRejectedValueOnce(new Error("private failure"));
    await app.invoke({ ...creative, clue: "third" }, { runId: "third" });
    expect((await app.previous()).details.candidates?.map(c => c.intended)).toEqual(["second", "first"]);
  });

  it("checks session validity around saving and hands off the saved media on same-run recovery", async () => {
    let current = true;
    app.save.mockImplementationOnce(async () => { current = false; return { path: "outbound/1.png" }; });
    const reply = await app.invoke(creative, { assertInvocationCurrent() { if (!current) throw Error("changed"); } });
    expect(reply.details.sourceReply).toBeUndefined();
    expect((await app.previous()).details).toMatchObject({ latest: "saved", candidates: [] });
    expect((await app.invoke(creative)).details.sourceReply).toHaveProperty("mediaUrls");
    expect(app.generate).toHaveBeenCalledOnce();
    expect(app.save).toHaveBeenCalledOnce();
  });

  it("passes cancellation to the image provider and drops late output", async () => {
    const ctrl = new AbortController();
    app.generate.mockImplementationOnce(async request => {
      expect(request.agentId).toBe("demo");
      ctrl.abort();
      expect(request.signal?.aborted).toBe(true);
      return okImage;
    });
    expect((await app.invoke(creative, {}, ctrl.signal)).details.sourceReply).toBeUndefined();
    expect(app.save).not.toHaveBeenCalled();
    expect(app.generate).toHaveBeenCalledOnce();
  });

  it("accepts natural changes after shutter time", async () => {
    source();
    app.generate.mockImplementationOnce(async () => { registry.clear(); return okImage; });
    expect((await app.invoke(current)).details.sourceReply).toHaveProperty("mediaUrls");
  });

  it("D04 strips location metadata from all three formats in memory", () => {
    expect(checkedImageBytes(pngWithGps, "image/png", "reference")).toEqual(png);
    expect(pngWithGps.includes("GPS")).toBe(true);
    const marker = Buffer.from("ffe10005475053", "hex");
    const taggedJpeg = Buffer.concat([jpeg.subarray(0, 2), marker, jpeg.subarray(2, -2), marker, jpeg.subarray(-2)]);
    expect(checkedImageBytes(taggedJpeg, "image/jpeg", "reference")).toEqual(jpeg);
    expect(checkedImageBytes(taggedJpeg, "image/jpeg", "output")).toBe(taggedJpeg);
    const taggedWebp = Buffer.concat([
      webp.subarray(0, 12), Buffer.from("565038580a0000000c000000000000000000", "hex"),
      webp.subarray(12), Buffer.from("455849460300000047505300", "hex"),
    ]);
    taggedWebp.writeUInt32LE(taggedWebp.length - 8, 4);
    const stripped = checkedImageBytes(taggedWebp, "image/webp", "reference");
    expect(stripped.includes("GPS")).toBe(false);
    expect(stripped.readUInt32LE(4)).toBe(stripped.length - 8);
    expect(stripped[20]).toBe(0);
  });

});
