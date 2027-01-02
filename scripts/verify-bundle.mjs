// Inspect npm's actual package selection, including both camera and discovery modules.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const npm = process.env.npm_execpath;
assert.ok(npm, "Run npm run verify:bundle after npm run build");
const cwd = fileURLToPath(new URL("..", import.meta.url));
const packed = JSON.parse(execFileSync(process.execPath,
  [npm, "pack", "--offline", "--ignore-scripts", "--dry-run", "--json"], { cwd, encoding: "utf8" }));
const [pkg] = packed?.filename ? [packed] : Object.values(packed);
const manifest = JSON.parse(readFileSync(new URL("../openclaw.plugin.json", import.meta.url), "utf8"));
assert.equal(pkg.name, manifest.id);
assert.equal(pkg.version, manifest.version);
const required = new Set([
  "package.json", "openclaw.plugin.json", "LICENSE", "assets/cities.json", "references/plugin-integration.md",
  "references/timeline-integration.md",
  "dist/scripts/native.js", "dist/scripts/plugin.js", "dist/scripts/scene-provider-protocol.js",
  "dist/scripts/camera.js", "dist/scripts/camera-request.js", "dist/scripts/recent-shots.js",
  "dist/scripts/images.js", "dist/scripts/avatars.js", "dist/scripts/reference-metadata.js", "dist/scripts/identity.js",
]);
for (const { path } of pkg.files) {
  assert.match(path, /^(?:dist\/scripts\/[\w-]+(?:\.d\.ts|\.js)|(?:README(?:_CN)?|CHANGELOG)\.md|(?:assets\/cities|openclaw\.plugin|package)\.json|assets\/cities\.md|references\/(?:plugin|timeline)-integration\.md|LICENSE)$/);
  assert.doesNotMatch(path, /persona-style|photo-scene|camera-composition/);
  required.delete(path);
}
assert.deepEqual([...required], [], "Incomplete native plugin package");
console.log(pkg.name, pkg.version, pkg.files.length, "files verified");
