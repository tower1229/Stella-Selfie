// Offline compatibility probe against an installed OpenClaw's public image runtime export.
// It injects a local provider fixture: no network, credentials, real photos, or paid generation.
// Usage: node scripts/verify-plugin-runtime.mjs <absolute OpenClaw package directory> [Stella bundle directory]
import fs from "node:fs";
import { crc32 } from "node:zlib";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const packageDir = process.argv[2];
if (!packageDir || !path.isAbsolute(packageDir)) throw new Error("Supply the installed OpenClaw package directory");
const requireHost = createRequire(path.join(packageDir, "package.json"));
const { generateImage } = await import(pathToFileURL(requireHost.resolve("openclaw/plugin-sdk/image-generation-runtime")).href);
const { resizeToJpeg } = await import(pathToFileURL(requireHost.resolve("openclaw/plugin-sdk/media-runtime")).href);
const require = createRequire(import.meta.url);
const stellaDir = process.argv[3] ?? fileURLToPath(new URL("..", import.meta.url));
const { generateForPlugin } = require(path.join(stellaDir, "dist/scripts/plugin.js"));
const samples = JSON.parse(fs.readFileSync(new URL("../tests/image-fixtures.json", import.meta.url), "utf8"));
const png = Buffer.from(samples.png, "base64");
// Keep dimensions, chunk lengths and checksums intact but destroy the compressed pixel stream.
const damaged = Buffer.from(png);
damaged.fill(0, 41, 52);
damaged.writeUInt32BE(crc32(damaged.subarray(37, 52)), 52);
const root = fs.mkdtempSync(path.join(os.tmpdir(), "stella-native-memory-"));
try {
  fs.mkdirSync(path.join(root, "assets"));
  function avatar(ext, data) {
    const file = "assets/avatar." + ext;
    fs.writeFileSync(path.join(root, file), data);
    fs.writeFileSync(path.join(root, "IDENTITY.md"), "Avatar: " + file + "\n");
  }
  let expected, output;
  let calls = 0;
  const provider = {
    id: "google", label: "Local probe fixture", defaultModel: "gemini-3-pro-image", models: ["gemini-3-pro-image", "gemini-nano-banana-3"],
    isConfigured: () => true,
    capabilities: { generate: { maxCount: 1 }, edit: { enabled: true, maxCount: 1, maxInputImages: 5, supportsResolution: true, supportsAspectRatio: true },
      geometry: { resolutions: ["1K", "2K", "4K"], aspectRatios: ["3:4"] } },
    generateImage: async request => {
      calls++;
      assert.equal(request.model, "gemini-nano-banana-3");
      assert.equal(request.prompt, 'A selfie of this person, 中文 "quote" & literal.');
      assert.equal(request.agentDir, path.join(root, "auth"));
      assert.equal(request.count, 1);
      assert.equal(request.resolution, "2K");
      assert.equal(request.aspectRatio, undefined);
      assert.deepEqual(request.inputImages[0].buffer, expected.buffer);
      assert.equal(request.inputImages[0].mimeType, expected.mimeType);
      return { images: [output], model: request.model };
    },
  };
  const call = () => generateForPlugin({
    config: { agents: { defaults: { mediaModels: { image: { primary: "google/gemini-3-pro-image" } } } } },
    runtime: {
      media: { resizeToJpeg },
      agent: { resolveAgentWorkspaceDir: () => root, resolveAgentDir: () => path.join(root, "auth") },
      imageGeneration: {
        listProviders: () => [provider],
        generate: params => generateImage(params, { getProvider: id => id === "google" ? provider : undefined, listProviders: () => [provider] }),
      },
    },
  }, { listAgentIds: () => ["main"] }, { schemaVersion: 2, agentId: "main", prompt: 'A selfie of this person, 中文 "quote" & literal.' });
  avatar("png", damaged);
  const stopped = await call();
  assert.equal(stopped.error?.code, "NO_VALID_REFERENCE");
  assert.equal(stopped.error.generationOutcome, "not_started");
  assert.equal(calls, 0);

  for (const [ext, data] of Object.entries(samples)) {
    expected = { buffer: Buffer.from(data, "base64"), mimeType: "image/" + ext };
    avatar(ext, expected.buffer);
    output = expected;
    const result = await call();
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(result.image, expected);
  }
  const validImages = Object.keys(samples).length;
  assert.equal(calls, validImages);
  output = { buffer: damaged, mimeType: "image/png" };
  const rejected = await call();
  assert.equal(rejected.error?.code, "OUTPUT_INVALID", JSON.stringify(rejected));
  assert.equal(rejected.error.generationOutcome, "succeeded");
  assert.equal(calls, validImages + 1);
  assert.deepEqual(fs.readdirSync(root).sort(), ["IDENTITY.md", "assets"]);
  console.log(JSON.stringify({ ok: true, hostVersion: JSON.parse(fs.readFileSync(path.join(packageDir, "package.json"), "utf8")).version,
    decoded: Object.keys(samples), badReferenceCalls: 0, badOutputCalls: calls - validImages,
    providerCalls: calls, nativeRuntimeReturnedBuffer: true, materialFilesCreated: false, networkUsed: false }));
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
