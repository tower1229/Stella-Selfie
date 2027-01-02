import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "..");
const syncTimeoutMs = 60_000;
const syncScript = path.join(repoRoot, "scripts", "sync-local-openclaw.mjs");

function runSync(args: string[]) {
  return spawnSync(process.execPath, [syncScript, ...args], {
    cwd: repoRoot,
    encoding: "utf8",
    timeout: syncTimeoutMs,
    windowsHide: true,
  });
}

describe("sync-local-openclaw script", () => {
  it("supports --help and rejects unknown or conflicting flags", () => {
    const help = runSync(["--help"]);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("sync:local-openclaw");

    const unknown = runSync(["--bogus-flag"]);
    expect(unknown.status).not.toBe(0);
    expect(unknown.stderr).toContain("Unknown argument");

    const conflict = runSync(["--enable", "--no-enable"]);
    expect(conflict.status).not.toBe(0);
    expect(conflict.stderr).toContain("Cannot combine");
  });

  it("validates pack and install plan in --no-build --dry-run without modifying stateDir", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "stella-sync-dry-"));
    try {
      const stubMjs = path.join(tempRoot, "openclaw.mjs");
      fs.writeFileSync(stubMjs, "// stub openclaw cli\n", "utf8");
      const stateDir = path.join(tempRoot, "state");
      const configPath = path.join(stateDir, "openclaw.json");
      const res = runSync([
        "--no-build",
        "--dry-run",
        "--state-dir",
        stateDir,
        "--config",
        configPath,
        "--openclaw-mjs",
        stubMjs,
      ]);
      expect(res.status, res.stderr || res.stdout).toBe(0);
      const summary = JSON.parse(res.stdout);
      expect(summary).toMatchObject({
        ok: true,
        dryRun: true,
        pluginId: "stella-selfie",
        alreadyInstalled: false,
      });
      expect(fs.existsSync(stateDir)).toBe(false);
      expect(fs.readdirSync(repoRoot).filter((name) => name.startsWith(".openclaw-sync-tmp-"))).toEqual([]);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }, syncTimeoutMs + 5_000);
});
