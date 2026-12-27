// Type-check Stella against one explicit SDK without loading the host or emitting JS.
import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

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
  const test = path.join(import.meta.dirname, "tests", "stella-sdk.mts");
  const options = {
    noEmit: true, strict: true, skipLibCheck: true, types: ["node"],
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext, paths: sdkPaths(root, pkg.exports),
  };
  const host = ts.createCompilerHost(options);
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([test], options, host));
  return { version: pkg.version, diagnostics: ts.formatDiagnostics(diagnostics, host) };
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
