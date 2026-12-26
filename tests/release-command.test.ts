import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { spawnSync } from "child_process";
import { afterEach, describe, expect, it } from "vitest";

const bundleModule = "../scripts/skill-bundle.mjs";
const repo = path.resolve(__dirname, "..");
let fixture: string;
afterEach(() => { if (fixture) fs.rmSync(fixture, { recursive: true, force: true }); });

describe("release command transport", () => {
  it.each([
    { scenario: "prepare", args: ["--prepare-only"] },
    { scenario: "publish to fake CLI", args: [] },
    { scenario: "version summary", args: [] },
    { scenario: "missing tag", args: ["--tag", "--prepare-only"] },
    { scenario: "missing changelog", args: ["--changelog", "--prepare-only"] },
  ])("preserves CLI arguments and the local-only boundary for $scenario", async ({ scenario, args: flags }) => {
    fixture = fs.mkdtempSync(path.join(os.tmpdir(), "stella release command-"));
    const { RUNTIME_FILES } = await import(bundleModule);
    for (const file of [...RUNTIME_FILES, "scripts/release-clawhub.mjs", "scripts/skill-bundle.mjs"]) {
      const target = path.join(fixture, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, file.endsWith(".js") ? "module.exports = {};" : fs.readFileSync(path.join(repo, file)));
    }
    const bin = path.join(fixture, "bin");
    fs.mkdirSync(bin);
    const receipt = path.join(fixture, "args.json");
    function installFixture(name: string, source: string) {
      if (process.platform === "win32") {
        const pkg = path.join(bin, "node_modules", name);
        fs.mkdirSync(pkg, { recursive: true });
        fs.writeFileSync(path.join(bin, `${name}.cmd`), "@exit /b 99\r\n");
        fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name, bin: { [name]: "entry.cjs" } }));
        fs.writeFileSync(path.join(pkg, "entry.cjs"), source);
      } else {
        fs.writeFileSync(path.join(bin, name), `#!${process.execPath}\n${source}\n`, { mode: 0o755 });
      }
    }
    installFixture("npm", "if (process.argv.slice(2).join(' ') !== 'run build') process.exit(1);");
    installFixture("clawhub", `
      const fs = require("node:fs");
      fs.writeFileSync(${JSON.stringify(receipt)}, JSON.stringify(process.argv.slice(2)));
    `);
    const changelog = 'line one "quoted" & 100%\n第二行 %PATH% | literal';
    const version = JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8")).version;
    const summary = "Choose a primary Avatar.\nExtra photos are optional.";
    fs.writeFileSync(path.join(fixture, "CHANGELOG.md"), [
      "# Changelog", `## ${version}1`, "Other release", `## ${version} (unreleased)`, "",
      summary, "", "### Migration", "Internal steps", "## 1.0.0", "Old release",
    ].join("\r\n"));
    const useSummary = scenario === "version summary";
    // Only fixture executables are visible, even if the maintainer is logged in.
    const result = spawnSync(process.execPath, [
      path.join(fixture, "scripts/release-clawhub.mjs"), "--skip-test",
      ...(useSummary ? [] : ["--changelog", changelog]), ...flags,
    ], {
      encoding: "utf8", env: { PATH: bin, SystemRoot: process.env.SystemRoot },
      cwd: fixture, timeout: 10000, windowsHide: true,
    });
    if (scenario.startsWith("missing")) {
      expect(result.status, result.stderr).toBe(2);
      expect(result.stderr).toContain(`Missing value for ${flags[0]}`);
      expect(fs.existsSync(receipt)).toBe(false);
      expect(fs.existsSync(path.join(fixture, "out"))).toBe(false);
      return;
    }
    expect(result.status, result.stderr).toBe(0);
    if (scenario === "prepare") {
      expect(fs.existsSync(receipt)).toBe(false);
      expect(result.stdout).toContain("Prepared locally");
      return;
    }
    const args = JSON.parse(fs.readFileSync(receipt, "utf8"));
    expect(args.slice(0, 4)).toEqual(["--workdir", fs.realpathSync(fixture), "skill", "publish"]);
    expect(args[4]).toMatch(/clawhub-candidates.*bundle$/);
    expect(fs.existsSync(path.join(args[4], "SKILL.md"))).toBe(true);
    expect(args[args.indexOf("--changelog") + 1]).toBe(useSummary ? summary : changelog);
    expect(args[args.indexOf("--version") + 1]).toBe(version);
    expect(result.stdout).toContain("Verify normal checks");
  });
});
