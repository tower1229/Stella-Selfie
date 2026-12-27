// Exercise the staged JavaScript with a disposable Agent and an offline host CLI.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepareSkillBundle } from "./skill-bundle.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const temp = fs.realpathSync(os.tmpdir());
const fixture = fs.mkdtempSync(path.join(temp, "stella-bundle-check-"));
const workspace = path.join(fixture, "Agent workspace");
const cli = path.join(fixture, "host.cjs");
const agentId = "fixture";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");

function run(entry, args, status = 0) {
  const env = { ...process.env, OPENCLAW_CLI_PATH: cli };
  for (const key of ["AvatarAllowedRoots", "AvatarMaxRefs", "AvatarBlendEnabled", "Provider", "NODE_PATH"]) delete env[key];
  const child = spawnSync(process.execPath, [entry, ...args], {
    cwd: fixture, env, encoding: "utf8", windowsHide: true, timeout: 30000,
  });
  if (child.error) throw child.error;
  assert.equal(child.status, status, child.stderr || child.stdout);
  return JSON.parse(child.stdout);
}

try {
  const bundle = prepareSkillBundle(root, fixture);
  const manifest = JSON.parse(fs.readFileSync(bundle.manifestPath, "utf8"));
  const read = name => fs.readFileSync(path.join(bundle.bundlePath, name), "utf8");
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.version, JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8")).version);
  assert.equal(manifest.version, pkg.version);
  assert.deepEqual(pkg.dependencies, {});
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(pkg.scripts, undefined);
  for (const file of manifest.files) {
    const data = fs.readFileSync(path.join(bundle.bundlePath, file.path));
    assert.equal(createHash("sha256").update(data).digest("hex"), file.sha256);
  }

  const agent = { id: agentId, workspace, agentDir: path.join(fixture, "auth") };
  const providers = [{
    id: "google", models: ["gemini-3-pro-image"],
    capabilities: { edit: { enabled: true, maxInputImages: 5 }, geometry: { resolutions: ["2K"] } },
  }];
  const responses = {
    "agents list --json": [agent],
    "config get skills --json": {},
    [`infer image providers --agent ${agentId} --json`]: { providers },
  };
  fs.writeFileSync(cli, `
    const responses = ${JSON.stringify(responses)};
    const key = process.argv.slice(2).join(" ");
    if (!Object.hasOwn(responses, key)) process.exit(2);
    process.stdout.write(JSON.stringify(responses[key]));
  `);
  fs.mkdirSync(path.join(workspace, "avatars"), { recursive: true });
  fs.mkdirSync(path.join(workspace, "persona"));
  const identityPath = path.join(workspace, "IDENTITY.md");
  const photoPath = path.join(workspace, "avatars/main#1.png");
  const profilePath = path.join(workspace, "persona/PERSONA_PROFILE.md");
  const profile = "## Identity\n- display_name: Private\n## Soul\n- aesthetic_bias: warm light\n";
  fs.writeFileSync(photoPath, png);
  fs.writeFileSync(profilePath, profile);
  const entry = path.join(bundle.bundlePath, "dist/scripts/skill.js");
  const style = run(entry, ["persona", agentId]);
  assert.deepEqual(style.style, { found: true, aesthetic_bias: "warm light", style_constraints: [] });
  assert.equal(fs.existsSync(identityPath), false);

  // The conflict example is a concrete contract for the Agent's final crop.
  const guide = read("references/timeline-integration.md");
  const prompt = guide.match(/### Callback with an outfit override[^]*?`{3}text\r?\n([^\r\n]+)/)?.[1];
  assert.ok(prompt, "Missing direct selfie callback example");
  assert.match(prompt, /red top.*café window/);
  assert.doesNotMatch(prompt, /white sweater|jeans|shoes|wide shot|holding a phone/i);
  const request = path.join(fixture, "request.json");
  const scenePath = path.join(fixture, "scene.json");
  fs.writeFileSync(scenePath, JSON.stringify({ intent: "current" }));
  assert.deepEqual(run(entry, ["scene", scenePath]).lookup, { query: "现在", mode: "read_only_fast" });
  fs.writeFileSync(request, JSON.stringify({ schemaVersion: 1, agentId, prompt,
    geography: { source: "explicit", city: "US/Hastings" } }));
  assert.equal(run(entry, ["prepare", request], 2).error.code, "CITY_UNVERIFIED");
  assert.equal(fs.existsSync(path.join(workspace, "stella-selfie")), false);
  fs.writeFileSync(request, JSON.stringify({ schemaVersion: 1, agentId, prompt, caption: "caption" }));
  fs.writeFileSync(identityPath, "AvatarsDir: avatars\n");
  assert.equal(run(entry, ["prepare", request], 2).error.code, "NO_VALID_REFERENCE");
  assert.equal(fs.existsSync(path.join(workspace, "stella-selfie")), false);

  const identity = "- **Avatar:** avatars/main#1.png\nAvatarsDir: avatars\n";
  fs.writeFileSync(identityPath, identity);
  const result = run(entry, ["prepare", request]);
  assert.equal(result.toolInput.prompt, prompt);
  assert.equal(result.caption, "caption");
  assert.equal(result.toolInput.images.length, 1);
  const [snapshot] = result.toolInput.images;
  assert.notEqual(snapshot, photoPath);
  assert.deepEqual(fs.readFileSync(snapshot), png);
  assert.equal(run(entry, ["release", agentId, result.referenceToken]).released, true);
  assert.equal(fs.existsSync(path.dirname(snapshot)), false);
  fs.writeFileSync(request, JSON.stringify({ schemaVersion: 1, agentId, prompt,
    geography: { source: "timeline", city: "CN/上海市/上海", id: "CN-310000" } }));
  const located = run(entry, ["prepare", request]);
  assert.equal(located.toolInput.prompt, prompt + "\nCity setting: 上海, CN.");
  assert.equal(run(entry, ["release", agentId, located.referenceToken]).released, true);
  // Tamper only with the throwaway staged asset. A different digest must
  // never cause a provider request with an unchecked caller-supplied name.
  const catalog = path.join(bundle.bundlePath, "assets/cities.json");
  fs.appendFileSync(catalog, " ");
  assert.equal(run(entry, ["prepare", request], 1).error.code, "CITY_CATALOG_UNAVAILABLE");
  fs.renameSync(catalog, catalog + ".unavailable");
  assert.equal(run(entry, ["prepare", request], 1).error.code, "CITY_CATALOG_UNAVAILABLE");
  assert.equal(fs.readFileSync(identityPath, "utf8"), identity);
  assert.equal(fs.readFileSync(profilePath, "utf8"), profile);
  assert.deepEqual(fs.readFileSync(photoPath), png);
  console.log(JSON.stringify({ ok: true, version: pkg.version, files: manifest.files.length,
    fingerprint: bundle.fingerprint, generationRequested: false }));
} finally {
  const actual = fs.realpathSync(fixture);
  assert.equal(path.dirname(actual), temp);
  assert.ok(path.basename(actual).startsWith("stella-bundle-check-"));
  fs.rmSync(actual, { recursive: true, force: true });
}
