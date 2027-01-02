import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateForPlugin, type ImageProvider, type ImageRequest, type NativeImageResult, type StellaHost } from "../scripts/plugin";
import * as images from "../scripts/images";

import { jpeg, png, pngWithGps, testMedia, webp } from "./image-fixtures";
const provider = {
  id: "google",
  models: ["gemini-nano-banana-3", "gemini-3-pro-image", "gemini-3.1-flash-image"],
  capabilities: {
    edit: { enabled: true, maxInputImages: 5, supportsResolution: true, supportsAspectRatio: true },
    geometry: { aspectRatios: ["1:1", "3:4"], resolutions: ["1K", "2K", "4K"] },
  },
};

describe("plugin native in-memory integration", () => {
  let root: string;
  let workspace: string;
  let config: Record<string, unknown>;
  let host: StellaHost<Record<string, unknown>>;
  let generate: ReturnType<typeof vi.fn<StellaHost<Record<string, unknown>>["runtime"]["imageGeneration"]["generate"]>>;
  let warnings: string[];
  const request: ImageRequest = { schemaVersion: 2, agentId: "main", prompt: 'A selfie of this person, 中文 "quote" & literal $text.\nLooking into the lens.' };
  const listAgentIds = () => ["main", "stella"];
  function call(r: ImageRequest = request) {
    return generateForPlugin(host, { listAgentIds, onWarning: m => warnings.push(m) }, r);
  }
  function options(value: Record<string, unknown>) {
    config.plugins = { entries: { "stella-selfie": { config: value } } };
  }
  function setProviders(...items: ImageProvider[]) {
    (host.runtime.imageGeneration.listProviders as ReturnType<typeof vi.fn>).mockReturnValue(items);
  }
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stella-plugin-"));
    workspace = path.join(root, "persona workspace");
    fs.mkdirSync(path.join(workspace, "assets"), { recursive: true });
    fs.writeFileSync(path.join(workspace, "assets", "main.png"), png);
    fs.writeFileSync(path.join(workspace, "IDENTITY.md"), "- **Avatar:** assets/main.png\n");
    config = { agents: { defaults: { mediaModels: { image: { primary: "google/gemini-3-pro-image" } } } } };
    warnings = [];
    for (const key of ["Provider", "AvatarBlendEnabled", "AvatarMaxRefs", "AvatarAllowedRoots"]) vi.stubEnv(key, undefined);
    generate = vi.fn().mockResolvedValue({
      images: [{ buffer: png, mimeType: "image/png" }],
      provider: "google",
      model: "gemini-nano-banana-3",
      ignoredOverrides: [],
    } satisfies NativeImageResult);
    host = {
      config,
      runtime: {
        media: testMedia(),
        agent: {
          resolveAgentWorkspaceDir: vi.fn(() => workspace),
          resolveAgentDir: vi.fn((_cfg, id) => path.join(root, "auth", id)),
        },
        imageGeneration: { listProviders: vi.fn(() => [provider]), generate },
      },
    };
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("uses the manifest's Nano Banana 3 default without host mediaModels and ignores legacy skill settings", async () => {
    config.agents = {};
    config.skills = { entries: { "stella-selfie": { config: { model: "google/gemini-3-pro-image" } } } };
    expect(await call()).toMatchObject({ ok: true });
    const manifest = JSON.parse(fs.readFileSync("openclaw.plugin.json", "utf8"));
    expect(manifest.configSchema.properties.model.default).toBe("google/gemini-nano-banana-3");
    expect(generate.mock.calls[0][0].modelOverride).toBe(manifest.configSchema.properties.model.default);
  });

  it("rejects an unsupported default before generation without falling back to the host model", async () => {
    setProviders({ ...provider, models: ["gemini-3-pro-image"] });
    expect(await call()).toMatchObject({
      ok: false, error: { code: "CONFIG_INVALID", stage: "validate", generationOutcome: "not_started" },
    });
    expect(generate).not.toHaveBeenCalled();
  });

  it("honors the explicit plugin model and ignores legacy environment variables", async () => {
    options({ model: "google/gemini-3.1-flash-image" });
    vi.stubEnv("AvatarMaxRefs", "99");
    generate.mockResolvedValue({
      images: [{ buffer: png, mimeType: "image/png" }],
      provider: "google",
      model: "gemini-3.1-flash-image",
      ignoredOverrides: [],
    });
    expect(await call()).toMatchObject({ ok: true });
    expect(generate.mock.calls[0][0].modelOverride).toBe("google/gemini-3.1-flash-image");
  });

  it("validates the city before native generation and only adds a canonical label", async () => {
    for (const city of ["幻灯城", "London", "US/Hastings"]) {
      const result = await call({ ...request, geography: { source: "explicit", city } });
      expect(result).toMatchObject({ ok: false, error: { code: "CITY_UNVERIFIED" } });
      expect(JSON.stringify(result)).not.toContain(city);
    }
    expect(generate).not.toHaveBeenCalled();
    const result = await call({ ...request, geography: { source: "timeline", city: "US/NE/Hastings" } });
    expect(result.ok).toBe(true);
    const sent = generate.mock.calls[0][0];
    expect(sent.prompt).toBe(request.prompt + "\nCity setting: Hastings, Nebraska, US.");
    expect(sent).not.toHaveProperty("geography");
    expect(JSON.stringify(sent)).not.toContain("timeline");
  });

  it("returns one image buffer with defaults, preserves prompt, and creates no material files", async () => {
    const before = fs.readdirSync(workspace);
    const result = await call();
    expect(result).toMatchObject({ ok: true, agentId: "main", image: { buffer: png, mimeType: "image/png" } });
    if (!result.ok) throw new Error("Expected success");
    expect(result.image.buffer).not.toBe(png);
    expect(result.image.buffer.equals(png)).toBe(true);
    expect(result).not.toHaveProperty("material");
    expect(result).not.toHaveProperty("filePath");
    expect(Number.isNaN(Date.parse(result.generatedAt))).toBe(false);
    expect(fs.readdirSync(workspace)).toEqual(before);
    expect(generate).toHaveBeenCalledTimes(1);
    const params = generate.mock.calls[0][0];
    expect(params).toMatchObject({
      cfg: config,
      prompt: request.prompt,
      count: 1,
      resolution: "2K",
      modelOverride: "google/gemini-nano-banana-3",
      autoProviderFallback: false,
      agentId: "main", agentDir: path.join(root, "auth", "main"),
    });
    expect(params.inputImages).toEqual([{ buffer: png, mimeType: "image/png" }]);
    expect(params).not.toHaveProperty("aspectRatio");
    expect(params).not.toHaveProperty("size");
    expect(host.runtime.imageGeneration.listProviders).toHaveBeenCalledWith({ config });
  });

  it("uses the bound Agent for both workspace and auth and passes explicit image hints", async () => {
    expect(await call({ ...request, agentId: "stella", resolution: "4K", aspectRatio: "3:4" })).toMatchObject({ ok: true, agentId: "stella" });
    expect(host.runtime.agent.resolveAgentWorkspaceDir).toHaveBeenCalledWith(config, "stella");
    expect(generate.mock.calls[0][0]).toMatchObject({ agentId: "stella", agentDir: path.join(root, "auth", "stella"), resolution: "4K", aspectRatio: "3:4" });
  });

  it("fails if main is not configured; it does not select the sole other Agent", async () => {
    const missing = await generateForPlugin(host, { listAgentIds: () => ["stella"] }, request);
    expect(missing).toMatchObject({ ok: false, error: { code: "AGENT_NOT_FOUND", generationOutcome: "not_started" } });
    if (missing.ok) throw new Error("Expected failure");
    expect(missing.error.actionHint).not.toMatch(/Google|网络|network/i);
    expect(generate).not.toHaveBeenCalled();
    expect(host.runtime.agent.resolveAgentWorkspaceDir).not.toHaveBeenCalled();
  });

  it.each([{ count: 2 }, { target: "elsewhere" }, { saveDir: "anywhere" }, { description: true }, { schemaVersion: 1 }, { agentId: undefined }, { resolution: "8K" }, { aspectRatio: "0:0" }])(
    "rejects unsupported request fields and hints before generation: %j", async extra => {
      const result = await call({ ...request, ...extra } as ImageRequest);
      expect(result).toMatchObject({ ok: false, error: { code: "INPUT_INVALID" } });
      if (result.ok) throw new Error("Expected failure");
      expect(result.error.actionHint).not.toMatch(/Google|网络|network/i);
      expect(generate).not.toHaveBeenCalled();
    },
  );

  it("retains a valid main reference when an optional directory is unavailable", async () => {
    options({ AvatarMaxRefs: 3 });
    fs.appendFileSync(path.join(workspace, "IDENTITY.md"), "AvatarsDir: missing\n");
    expect(await call()).toMatchObject({ ok: true });
    expect(warnings.join("\n")).toContain("AvatarsDir not found");
  });

  it.each(["", "Avatar:", "Avatar: assets/missing.png", "Avatar: assets/broken.png", "Avatar: private.png"])(
    "requires a valid authorized Avatar even with usable extra images (%s)", async line => {
      fs.writeFileSync(path.join(workspace, "private.png"), png);
      fs.writeFileSync(path.join(workspace, "assets/broken.png"), "invalid");
      const identity = `${line}\nAvatarsDir: assets\n`;
      fs.writeFileSync(path.join(workspace, "IDENTITY.md"), identity);
      expect(await call()).toMatchObject({
        ok: false,
        error: {
          code: "NO_VALID_REFERENCE",
          stage: "reference",
          generationOutcome: "not_started",
          actionHint: expect.stringContaining("Avatar"),
        },
      });
      expect(generate).not.toHaveBeenCalled();
      expect(fs.readFileSync(path.join(workspace, "IDENTITY.md"), "utf8")).toBe(identity);
      expect(fs.readFileSync(path.join(workspace, "assets/main.png"))).toEqual(png);
    },
  );

  it.each([
    ["jpeg", Buffer.from("ffd8ffd9", "hex")],
    ["jpeg", jpeg.subarray(0, -2)],
    ["jpeg", Buffer.concat([jpeg, Buffer.from("trailer")])],
    ["png", png.subarray(0, 24)],
    ["png", png.subarray(0, -12)],
    ["png", Buffer.concat([png.subarray(0, 33), png.subarray(-12)])],
    ["webp", webp.subarray(0, 16)],
    ["webp", webp.subarray(0, -1)],
  ] as const)("rejects truncated or empty %s on both sides of the provider boundary (%#)", async (ext, buffer) => {
    const avatar = path.join(workspace, "assets", "main.png");
    fs.writeFileSync(avatar, buffer);
    expect(await call()).toMatchObject({
      ok: false, error: { code: "NO_VALID_REFERENCE", stage: "reference", generationOutcome: "not_started" },
    });
    expect(generate).not.toHaveBeenCalled();

    fs.writeFileSync(avatar, png);
    generate.mockResolvedValueOnce({
      images: [{ buffer, mimeType: "image/" + ext }], provider: "google", model: "gemini-nano-banana-3", ignoredOverrides: [],
    });
    expect(await call()).toMatchObject({
      ok: false, error: { code: "OUTPUT_INVALID", stage: "generate", generationOutcome: "succeeded" },
    });
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("requires the host decoder and protects the provider call from a decode error", async () => {
    const probe = vi.spyOn(host.runtime.media, "resizeToJpeg").mockRejectedValueOnce(new Error("PRIVATE_PATH"));
    const first = await call();
    expect(first).toMatchObject({ ok: false, error: { code: "NO_VALID_REFERENCE", generationOutcome: "not_started" } });
    expect(probe).toHaveBeenCalledWith({ buffer: png, maxSide: 1, quality: 75 });
    expect(JSON.stringify([first, warnings])).not.toContain("PRIVATE_PATH");
    Reflect.deleteProperty(host.runtime.media, "resizeToJpeg");
    expect(await call()).toMatchObject({ ok: false, error: { code: "MEDIA_UNAVAILABLE", generationOutcome: "not_started" } });
    expect(generate).not.toHaveBeenCalled();
  });

  it("rejects a decoder failure after generation without disclosing details or repeating the call", async () => {
    const decode = vi.spyOn(host.runtime.media, "resizeToJpeg")
      .mockResolvedValueOnce(jpeg).mockRejectedValueOnce(new Error("PRIVATE_BYTES"));
    const result = await call();
    expect(decode).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ ok: false, error: { code: "OUTPUT_INVALID", stage: "generate", generationOutcome: "succeeded" } });
    expect(JSON.stringify(result)).not.toContain("PRIVATE_BYTES");
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("skips a damaged optional picture and still selects the next intact reference", async () => {
    options({ AvatarBlendEnabled: true, AvatarMaxRefs: 2 });
    fs.mkdirSync(path.join(workspace, "assets", "extras"));
    fs.appendFileSync(path.join(workspace, "IDENTITY.md"), "AvatarsDir: assets/extras\n");
    fs.writeFileSync(path.join(workspace, "assets/extras/z.webp"), webp);
    fs.writeFileSync(path.join(workspace, "assets/extras/a.jpg"), Buffer.from("ffd8ffd9", "hex"));
    expect(await call()).toMatchObject({ ok: true });
    expect(warnings).toContain("Invalid optional reference image.");
    expect(generate.mock.calls[0][0].inputImages).toEqual([
      { buffer: png, mimeType: "image/png" }, { buffer: webp, mimeType: "image/webp" },
    ]);
  });

  it("rejects ambiguous identity without choosing an image or rewriting the file", async () => {
    const identity = "Avatar: assets/main.png\n- **Avatar:** assets/private.png\n";
    const file = path.join(workspace, "IDENTITY.md");
    fs.writeFileSync(file, identity);
    const result = await call();
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "IDENTITY_UNREADABLE",
        message: expect.stringContaining("Duplicate Avatar"),
        stage: "reference",
        generationOutcome: "not_started",
      },
    });
    expect(JSON.stringify(result)).not.toContain("private.png");
    expect(generate).not.toHaveBeenCalled();
    expect(fs.readFileSync(file, "utf8")).toBe(identity);
  });

  it("deduplicates a main reference in the same directory and defaults AvatarMaxRefs to 1", async () => {
    fs.appendFileSync(path.join(workspace, "IDENTITY.md"), "AvatarsDir: assets\n");
    expect(await call()).toMatchObject({ ok: true });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][0].inputImages).toHaveLength(1);
  });

  it("strips EXIF/GPS location metadata in memory even when called without camera wrapper", async () => {
    fs.writeFileSync(path.join(workspace, "assets", "main.png"), pngWithGps);
    expect(await call()).toMatchObject({ ok: true });
    expect(generate.mock.calls[0][0].inputImages[0].buffer.includes("GPS")).toBe(false);
  });

  it("keeps blend disabled main-only even if valid extra pictures exist", async () => {
    options({ AvatarBlendEnabled: false });
    fs.writeFileSync(path.join(workspace, "IDENTITY.md"), "Avatar: missing.png\nAvatarsDir: assets\n");
    const result = await call();
    expect(result).toMatchObject({ ok: false, error: { code: "NO_VALID_REFERENCE" } });
    if (result.ok) throw new Error("Expected failure");
    expect(result.error.actionHint).not.toMatch(/Google|网络|network/i);
    expect(generate).not.toHaveBeenCalled();
  });

  it("honors custom allowed roots without mutating process environment", async () => {
    const external = path.join(root, "external");
    fs.mkdirSync(external);
    fs.writeFileSync(path.join(external, "ref.png"), png);
    fs.writeFileSync(path.join(workspace, "IDENTITY.md"), `Avatar: ${path.join(external, "ref.png")}\n`);
    expect(await call()).toMatchObject({ ok: false, error: { code: "NO_VALID_REFERENCE" } });
    options({ AvatarAllowedRoots: [external] });
    expect(await call()).toMatchObject({ ok: true });
    expect(process.env.AvatarAllowedRoots).toBeUndefined();
  });

  it.each([null, [], {}, "bad-json", ["relative"]])("fails closed for invalid root configuration: %j", async roots => {
    options({ AvatarAllowedRoots: roots });
    expect(await call()).toMatchObject({ ok: false, error: { code: "CONFIG_INVALID" } });
    expect(generate).not.toHaveBeenCalled();
  });

  it.each([{ model: null }, { model: "" }, { model: "google" }, { model: "google/unknown" }, { AvatarMaxRefs: 6 }, { AvatarMaxRefs: "3junk" }, { AvatarBlendEnabled: null }])(
    "rejects invalid native configuration without calling generation: %j", async value => {
      options(value);
      expect(await call()).toMatchObject({ ok: false, error: { code: "CONFIG_INVALID" } });
      expect(generate).not.toHaveBeenCalled();
    },
  );

  it("accepts host-native non-Google models (fal/openai/openrouter/minimax) based on capabilities", async () => {
    setProviders({ id: "fal", models: ["model"], capabilities: { edit: { enabled: true, maxInputImages: 1 } } });
    options({ model: "fal/model", AvatarMaxRefs: 1 });
    generate.mockResolvedValue({ images: [{ buffer: png, mimeType: "image/png" }], provider: "fal", model: "model", ignoredOverrides: [] });
    expect(await call()).toMatchObject({ ok: true });
    expect(generate.mock.calls[0][0].modelOverride).toBe("fal/model");

    setProviders({ id: "openai", models: ["gpt-image-2"], capabilities: { edit: { enabled: true, maxInputImages: 5, supportsResolution: false } } });
    options({ model: "openai/gpt-image-2" });
    generate.mockResolvedValue({ images: [{ buffer: png, mimeType: "image/png" }], provider: "openai", model: "gpt-image-2", ignoredOverrides: [] });
    expect(await call()).toMatchObject({ ok: true });
    expect(generate.mock.calls[1][0]).not.toHaveProperty("resolution");

    setProviders({ id: "openrouter", models: ["google/gemini-3.1-flash-image-preview"], capabilities: { edit: { enabled: true, maxInputImages: 5 }, geometry: { resolutions: ["1K", "2K", "4K"] } } });
    options({ model: "openrouter/google/gemini-3.1-flash-image-preview" });
    generate.mockResolvedValue({ images: [{ buffer: png, mimeType: "image/png" }], provider: "openrouter", model: "google/gemini-3.1-flash-image-preview", ignoredOverrides: [] });
    expect(await call()).toMatchObject({ ok: true });
    expect(generate.mock.calls[2][0]).toMatchObject({ modelOverride: "openrouter/google/gemini-3.1-flash-image-preview", resolution: "2K" });
  });

  it("rejects models that cannot edit reference images or unsupported geometry", async () => {
    setProviders({ id: "vydra", models: ["grok-imagine"], capabilities: { edit: { enabled: false } } });
    options({ model: "vydra/grok-imagine", AvatarMaxRefs: 1 });
    expect(await call()).toMatchObject({ ok: false, error: { code: "CONFIG_INVALID" } });

    setProviders({ id: "openai", models: ["gpt-image-2"], capabilities: { edit: { enabled: true, maxInputImages: 5, supportsResolution: false } } });
    options({ model: "openai/gpt-image-2" });
    expect(await call({ ...request, aspectRatio: "3:4" })).toMatchObject({ ok: false, error: { code: "INPUT_INVALID" } });
    expect(await call({ ...request, resolution: "2K" })).toMatchObject({ ok: false, error: { code: "INPUT_INVALID" } });
    expect(generate).not.toHaveBeenCalled();
  });

  it("rejects an outside directory junction under the default roots", async () => {
    const external = path.join(root, "private");
    fs.mkdirSync(external);
    fs.writeFileSync(path.join(external, "ref.png"), png);
    fs.rmSync(path.join(workspace, "assets"), { recursive: true });
    fs.symlinkSync(external, path.join(workspace, "assets"), "junction");
    fs.writeFileSync(path.join(workspace, "IDENTITY.md"), "Avatar: assets/ref.png\nAvatarsDir: assets\n");
    expect(await call()).toMatchObject({ ok: false, error: { code: "NO_VALID_REFERENCE" } });
    expect(generate).not.toHaveBeenCalled();
  });

  it("does not reopen reference paths after passing validated buffers", async () => {
    const spy = vi.spyOn(images, "readReferenceImage");
    generate.mockImplementationOnce(async params => {
      fs.writeFileSync(path.join(workspace, "assets/main.png"), "changed after dispatch");
      expect(params.inputImages[0].buffer).toEqual(png);
      return { images: [{ buffer: png, mimeType: "image/png" }], provider: "google", model: "gemini-nano-banana-3", ignoredOverrides: [] };
    });
    expect(await call()).toMatchObject({ ok: true });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it.each([
    { images: [] },
    { images: [{ buffer: png, mimeType: "image/png" }, { buffer: png, mimeType: "image/png" }] },
    { images: [{ buffer: Buffer.alloc(0), mimeType: "image/png" }] },
    { images: [{ buffer: png, mimeType: "image/jpeg" }] },
    { provider: "fal" },
    { model: "gemini-3-pro-image" },
    { ignoredOverrides: [{ key: "resolution", value: "2K" }] },
  ])("reports invalid native outputs without retrying or fabricating a file: %j", async override => {
    generate.mockResolvedValue({ images: [{ buffer: png, mimeType: "image/png" }], provider: "google", model: "gemini-nano-banana-3", ignoredOverrides: [], ...override });
    expect(await call()).toMatchObject({ ok: false, error: { code: "OUTPUT_INVALID", generationOutcome: "succeeded" } });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(path.join(workspace, "stella-selfie"))).toBe(false);
  });

  it("returns an explicit timeout with uncertain outcome and never echoes the raw credential", async () => {
    generate.mockRejectedValue(Object.assign(new Error("api_key=private-test-key"), { code: "ETIMEDOUT" }));
    const result = await call();
    expect(result).toMatchObject({ ok: false, error: { code: "TIMEOUT", stage: "generate", generationOutcome: "unknown" } });
    expect(JSON.stringify(result)).not.toContain("private-test-key");
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("keeps concurrent Agent references, settings and auth directories independent", async () => {
    const other = path.join(root, "other workspace");
    const references = path.join(root, "other approved references");
    fs.mkdirSync(other);
    fs.mkdirSync(references);
    fs.writeFileSync(path.join(references, "other.jpg"), jpeg);
    fs.writeFileSync(path.join(other, "IDENTITY.md"), `Avatar: ${path.join(references, "other.jpg")}\n`);
    const otherConfig = {
      agents: { defaults: { mediaModels: { image: { primary: "google/gemini-3-pro-image" } } } },
      plugins: { entries: { "stella-selfie": { config: { model: "google/gemini-3-pro-image", AvatarAllowedRoots: [references], AvatarMaxRefs: 1 } } } },
    };
    const otherGenerate = vi.fn(async (params) => {
      await Promise.resolve();
      expect(params.inputImages[0].buffer).toEqual(jpeg);
      expect(params.agentId).toBe("other");
      expect(params.agentDir).toBe(path.join(root, "auth/other"));
      return { images: [{ buffer: png, mimeType: "image/png" }], provider: "google", model: "gemini-3-pro-image", ignoredOverrides: [] };
    });
    const otherHost = {
      config: otherConfig,
      runtime: {
        media: testMedia(),
        agent: { resolveAgentWorkspaceDir: () => other, resolveAgentDir: () => path.join(root, "auth/other") },
        imageGeneration: { listProviders: () => [provider], generate: otherGenerate },
      },
    };
    const [first, second] = await Promise.all([
      call(),
      generateForPlugin(otherHost, { listAgentIds: () => ["other"] }, { ...request, agentId: "other" }),
    ]);
    expect(first).toMatchObject({ ok: true, agentId: "main" });
    expect(second).toMatchObject({ ok: true, agentId: "other" });
    expect(generate.mock.calls[0][0].modelOverride).toBe("google/gemini-nano-banana-3");
    expect(otherGenerate.mock.calls[0][0].modelOverride).toBe("google/gemini-3-pro-image");
    expect(generate.mock.calls[0][0].inputImages[0].buffer).toEqual(png);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(otherGenerate).toHaveBeenCalledTimes(1);
    expect(fs.readdirSync(other)).toEqual(["IDENTITY.md"]);
  });
});
