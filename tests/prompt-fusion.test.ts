import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareImageRequest, type ImageProvider, type StellaHost } from "../scripts/plugin";
import { photoPrompt } from "../scripts/photo-city";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);

describe("final prompt geography and handoff validation", () => {
  let root: string;
  let host: StellaHost<Record<string, unknown>>;
  const provider: ImageProvider = {
    id: "google",
    models: ["gemini-3-pro-image"],
    capabilities: { edit: { enabled: true, maxInputImages: 5 } },
  };
  const listAgentIds = () => ["stella"];

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stella-final-prompt-"));
    fs.mkdirSync(path.join(root, "assets"));
    fs.writeFileSync(path.join(root, "assets/main.png"), png);
    fs.writeFileSync(path.join(root, "IDENTITY.md"), "Avatar: assets/main.png\n");
    host = {
      config: { agents: { defaults: { mediaModels: { image: { primary: "google/gemini-3-pro-image" } } } } },
      runtime: {
        agent: {
          resolveAgentWorkspaceDir: () => root,
          resolveAgentDir: () => path.join(root, "auth"),
        },
        imageGeneration: {
          listProviders: () => [provider],
          generate: vi.fn(),
        },
      },
    };
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("omits unverified automatic geography and keeps closed-interior explicit cities hidden", () => {
    const prompt = "A close-up by the window.";
    for (const geography of [
      { city: "幻灯城", source: "timeline" as const },
      { city: "Paris", source: "persona" as const },
      { city: "Tokyo", timezone: "Asia/Shanghai", source: "timeline" as const },
      { city: "京都", source: "explicit" as const, visible: false },
    ]) {
      expect(photoPrompt(prompt, geography)).toBe(prompt);
    }
  });

  it("rejects inline unverified cities, forged fields, and invalid sources before reading references", () => {
    for (const prompt of ["Portrait\nCity setting: 幻灯城", "肖像，所在城市：幻灯城", "city_selector=US/Test"]) {
      expect(() => prepareImageRequest(host, { listAgentIds }, { schemaVersion: 1, agentId: "stella", prompt }))
        .toThrow(expect.objectContaining({ code: "CITY_IN_PROMPT" }));
    }
    for (const [geography, code] of [
      [{ city: "幻灯城", source: "explicit" }, "CITY_UNVERIFIED"],
      [{ city: "幻灯城", source: "timeline" }, "CITY_IN_PROMPT"],
      [{ city: "杭州", source: "timeline", verified: true }, "INPUT_INVALID"],
      [{ city: "杭州", source: "guess" }, "INPUT_INVALID"],
    ] as const) {
      expect(() => prepareImageRequest(
        host,
        { listAgentIds },
        { schemaVersion: 1, agentId: "stella", prompt: "幻灯城的照片", geography } as Parameters<typeof prepareImageRequest>[2],
      )).toThrow(expect.objectContaining({ code }));
    }
    expect(fs.existsSync(path.join(root, "stella-selfie"))).toBe(false);
  });

  it("preserves exact composition, whitespace, and appends only verified visible city label", () => {
    const prompts = [
      "A mirror selfie of this person, in a red dress, showing full body reflection.",
      "A first-person front-camera POV selfie of this person, smiling, chest-up, dark neon.",
      "  自然光，胶片质感。\n窗边的近景。  ",
    ];
    for (const prompt of prompts) {
      const prepared = prepareImageRequest(host, { listAgentIds }, {
        schemaVersion: 1,
        agentId: "stella",
        prompt,
        geography: { source: "explicit", city: "JP/22/Kyoto" },
      });
      expect(prepared.params.prompt).toBe(prompt + "\nCity setting: Kyoto, JP.");
      expect(prepared.params.modelOverride).toBe("google/gemini-3-pro-image");
      expect(prepared.params.count).toBe(1);
    }
  });
});
