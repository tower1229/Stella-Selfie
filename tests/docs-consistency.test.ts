import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

function readRepoFile(...parts: string[]): string {
  return fs.readFileSync(path.resolve(__dirname, "..", ...parts), "utf-8");
}

describe("native plugin documentation contract", () => {
  it("documents stella-selfie as the sole native plugin owner without standalone/skills.entries drift", () => {
    const readme = readRepoFile("README.md");
    const readmeCn = readRepoFile("README_CN.md");
    const pluginDoc = readRepoFile("references", "plugin-integration.md");
    const manifest = JSON.parse(readRepoFile("openclaw.plugin.json"));
    const pkg = JSON.parse(readRepoFile("package.json"));

    expect(manifest.id).toBe("stella-selfie");
    expect(manifest.contracts?.tools).toEqual(["stella_selfie"]);
    expect(manifest.configSchema?.properties).not.toHaveProperty("standalone");
    expect(pkg.dependencies).toEqual({});
    expect(pkg.engines?.node).toBe(">=24.22.1 <25 || >=26.12.1");

    for (const doc of [readme, readmeCn, pluginDoc]) {
      expect(doc).toContain("plugins.entries.stella-selfie.config");
      expect(doc).toContain("SceneProvider v1");
      expect(doc).toContain("SceneProvider v2");
      expect(doc).toContain("observeCurrent");
      expect(doc).not.toContain("SKILL.md");
      expect(doc).not.toContain("SOUL.fragment.md");
      expect(doc).not.toContain("config.selfie.enabled");
      expect(doc).not.toContain("config.standalone");
    }
  });

  it("keeps README local markdown links valid", () => {
    for (const file of ["README.md", "README_CN.md"]) {
      const content = readRepoFile(file);
      for (const match of content.matchAll(/\]\((\.?\/?[^)#:\s]+)(?:#[^)]+)?\)/g)) {
        const target = match[1]!;
        if (/^(?:https?:|mailto:)/i.test(target)) continue;
        const resolved = path.resolve(__dirname, "..", decodeURIComponent(target));
        expect(fs.existsSync(resolved), `${file} -> ${target}`).toBe(true);
      }
    }
  });

  it("keeps core timeline continuity and privacy guidance in docs", () => {
    const timelineDoc = readRepoFile("references", "timeline-integration.md");
    const sceneDoc = readRepoFile("docs", "tri-suite", "scene-and-photo.md");
    expect(timelineDoc).toContain("SceneProvider v1");
    expect(timelineDoc).toContain("photoScene");
    expect(sceneDoc).toContain("SceneProvider v1");
    expect(sceneDoc).toContain("stella_selfie");
    for (const doc of [timelineDoc, sceneDoc]) {
      expect(doc).toContain("SceneProvider v2");
      expect(doc).toContain("observeCurrent");
      expect(doc).toContain("previous");
      expect(doc).toContain("revisitScene");
    }
  });
});
