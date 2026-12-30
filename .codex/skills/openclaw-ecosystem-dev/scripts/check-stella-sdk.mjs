// Type-check Stella against one explicit SDK without loading the host or emitting JS.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);

function sdkPaths(root, exports) {
  const paths = {};
  for (const name of ["plugin-entry", "agent-scope-runtime"]) {
    const key = "./plugin-sdk/" + name;
    const types = exports?.[key]?.types;
    if (typeof types !== "string" || !types.startsWith("./") || !/\.d\.[cm]?ts$/.test(types)) {
      throw new Error("Cannot verify the public types for " + key);
    }
    const file = realpathSync(path.resolve(root, types));
    const relative = path.relative(root, file);
    if (path.isAbsolute(relative) || relative.split(path.sep)[0] === ".." || !statSync(file).isFile()) {
      throw new Error("Invalid declaration path for " + key);
    }
    paths["openclaw/plugin-sdk/" + name] = [file];
  }
  return paths;
}

export function checkSdk(directory) {
  if (!path.isAbsolute(directory)) throw new Error("Provide an absolute OpenClaw package directory");
  const root = realpathSync(directory);
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  if (pkg.name !== "openclaw" || !pkg.version) throw new Error("Expected the openclaw package directory");
  const testFile = path.join(import.meta.dirname, "tests", "stella-sdk.mts");
  const tscBin = path.join(path.dirname(require.resolve("typescript/package.json")), "bin", "tsc");
  const tempDir = mkdtempSync(path.join(tmpdir(), "stella-sdk-check-"));
  const tempTsconfig = path.join(tempDir, "tsconfig.json");
  try {
    const repoTypesNode = path.resolve(import.meta.dirname, "../../../../node_modules/@types");
    writeFileSync(tempTsconfig, JSON.stringify({
      compilerOptions: {
        noEmit: true,
        strict: true,
        skipLibCheck: true,
        typeRoots: [repoTypesNode],
        types: ["node"],
        target: "ES2022",
        module: "NodeNext",
        moduleResolution: "NodeNext",
        paths: sdkPaths(root, pkg.exports),
      },
      files: [testFile],
    }, null, 2));
    const result = spawnSync(
      process.execPath,
      [tscBin, "--noEmit", "--pretty", "false", "-p", tempTsconfig],
      { encoding: "utf8", windowsHide: true, timeout: 60_000 },
    );
    if (result.error) throw result.error;
    const diagnostics = result.status === 0
      ? ""
      : [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    return { version: pkg.version, diagnostics };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 3) throw new Error("Usage: node check-stella-sdk.mjs <absolute-openclaw-package-directory>");
    const { version, diagnostics } = checkSdk(process.argv[2]);
    if (diagnostics) {
      console.error("OpenClaw " + version + "\n" + diagnostics);
      process.exitCode = 1;
    } else {
      console.log("OpenClaw " + version + " — Stella SDK type check passed (no runtime calls)");
    }
  } catch (error) {
    console.error("SDK check unavailable:", error.message);
    process.exitCode = 2;
  }
}
