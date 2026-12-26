import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildBootstrapAvatarPrompt,
  hasValidAvatar,
  installBootstrapAvatar,
  patchIdentityAvatarLine,
} from "../scripts/avatars";
import {
  commitBootstrapAvatar,
  prepareBootstrapAvatar,
  type ChatState,
} from "../scripts/chat";
import { InputError } from "../scripts/errors";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);
const jpg = Buffer.from("ffd8ffd9", "hex");

const sampleSeed = {
  display_name: "Stella",
  age: "26",
  gender: "Female",
  life_stage: "young_professional",
  aesthetic_bias: "暖阳自然胶片感",
  default_outing_style: "浅色针织开衫配高腰牛仔裤",
  base_environment: "采光极佳的个人温馨公寓",
  home_city: "Hangzhou",
};

describe("bootstrap avatar prompt & surgical IDENTITY.md patching (SF-3)", () => {
  it("builds a canonical portrait prompt from avatar_prompt_seed and rejects empty seeds", () => {
    const prompt = buildBootstrapAvatarPrompt(sampleSeed);
    expect(prompt).toContain("26-year-old Female young professional");
    expect(prompt).toContain("wearing 浅色针织开衫配高腰牛仔裤");
    expect(prompt).toContain("采光极佳的个人温馨公寓 (Hangzhou)");
    expect(prompt).toContain("photography aesthetic: 暖阳自然胶片感");

    expect(() => buildBootstrapAvatarPrompt({})).toThrow(InputError);
  });

  it("surgically updates ONLY the Avatar: line in Zhuang-Yan IDENTITY.md format", () => {
    const original = [
      "- Name: Stella",
      "- Creature: human",
      "- Vibe: warm",
      "- Emoji: ✨",
      "- Avatar:",
      "",
      "- Age: 26",
      "- Gender: Female",
      "- City: Hangzhou",
      "- AvatarsDir: ./avatars",
      "# custom note stays intact",
      "",
    ].join("\n");

    const updated = patchIdentityAvatarLine(original, "./assets/avatar-main.png");
    expect(updated).toBe(
      [
        "- Name: Stella",
        "- Creature: human",
        "- Vibe: warm",
        "- Emoji: ✨",
        "- Avatar: ./assets/avatar-main.png",
        "",
        "- Age: 26",
        "- Gender: Female",
        "- City: Hangzhou",
        "- AvatarsDir: ./avatars",
        "# custom note stays intact",
        "",
      ].join("\n"),
    );
  });

  it("preserves bold Avatar syntax, CRLF line endings, and appends cleanly when Avatar line is absent", () => {
    const boldCrlf = "- **Name:** Stella\r\n- **Avatar:** \r\n- **City:** Hangzhou\r\n";
    expect(patchIdentityAvatarLine(boldCrlf, "./assets/avatar-main.jpg")).toBe(
      "- **Name:** Stella\r\n- **Avatar:** ./assets/avatar-main.jpg\r\n- **City:** Hangzhou\r\n",
    );

    const noAvatar = "- Name: Stella\n- City: Hangzhou\n";
    expect(patchIdentityAvatarLine(noAvatar, "./assets/avatar-main.png")).toBe(
      "- Name: Stella\n- City: Hangzhou\n- Avatar: ./assets/avatar-main.png\n",
    );
  });
});

describe("bootstrap avatar installation, overwrite protection & chat helpers (SF-3)", () => {
  let root: string;
  let state: ChatState;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "stella-bootstrap-"));
    state = {
      agents: [{ id: "stella", workspace: root, agentDir: path.join(root, "auth") }],
      skills: {},
      providers: [
        {
          id: "google",
          models: ["gemini-3-pro-image"],
          capabilities: {
            edit: { enabled: true, maxInputImages: 5 },
            geometry: { resolutions: ["1K", "2K", "4K"], aspectRatios: ["3:4"] },
          },
        },
      ],
    };
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("prepares and commits bootstrap avatar into assets/ and updates only Avatar: when IDENTITY.md has empty Avatar", () => {
    const initialIdentity = [
      "- Name: Stella",
      "- Creature: human",
      "- Vibe: warm",
      "- Emoji: ✨",
      "- Avatar:",
      "",
      "- Age: 26",
      "- City: Hangzhou",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(root, "IDENTITY.md"), initialIdentity, "utf8");
    expect(hasValidAvatar(root)).toBe(false);

    const prepared = prepareBootstrapAvatar(
      {
        schemaVersion: 1,
        agentId: "stella",
        avatar_prompt_seed: sampleSeed,
        aspectRatio: "3:4",
      },
      state,
    );
    expect(prepared).toMatchObject({
      schemaVersion: 1,
      ok: true,
      mode: "bootstrap",
      agentId: "stella",
      toolInput: {
        model: "google/gemini-3-pro-image",
        count: 1,
        resolution: "2K",
        aspectRatio: "3:4",
      },
    });
    expect(prepared.toolInput).not.toHaveProperty("images");

    // Simulate host-delivered generated image in a temporary location
    const generatedPath = path.join(root, "generated-temp.bin");
    fs.writeFileSync(generatedPath, png);

    const committed = commitBootstrapAvatar(state.agents[0], {
      schemaVersion: 1,
      agentId: "stella",
      sourceImagePath: generatedPath,
    });
    expect(committed).toMatchObject({
      schemaVersion: 1,
      ok: true,
      mode: "bootstrap",
      agentId: "stella",
      avatarRelativePath: "./assets/avatar-main.png",
      mimeType: "image/png",
      identityUpdated: true,
    });

    expect(fs.readFileSync(path.join(root, "assets", "avatar-main.png"))).toEqual(png);
    const updatedIdentity = fs.readFileSync(path.join(root, "IDENTITY.md"), "utf8");
    expect(updatedIdentity).toContain("- Avatar: ./assets/avatar-main.png");
    expect(updatedIdentity).toContain("- Name: Stella");
    expect(updatedIdentity).toContain("- Age: 26");
    expect(updatedIdentity).toContain("- City: Hangzhou");
    expect(hasValidAvatar(root)).toBe(true);
  });

  it("refuses to overwrite an existing valid Avatar by default in both prepare and install/commit", () => {
    fs.mkdirSync(path.join(root, "assets"), { recursive: true });
    fs.writeFileSync(path.join(root, "assets", "existing.png"), png);
    const originalIdentity = "- Name: Stella\n- Avatar: ./assets/existing.png\n- City: Hangzhou\n";
    fs.writeFileSync(path.join(root, "IDENTITY.md"), originalIdentity, "utf8");

    expect(hasValidAvatar(root)).toBe(true);

    try {
      prepareBootstrapAvatar(
        { schemaVersion: 1, agentId: "stella", avatar_prompt_seed: sampleSeed },
        state,
      );
      expect.unreachable("Should refuse when valid Avatar already exists");
    } catch (error) {
      expect(error).toBeInstanceOf(InputError);
      expect((error as InputError).code).toBe("AVATAR_ALREADY_EXISTS");
    }

    try {
      installBootstrapAvatar({ workspaceRoot: root, imageBuffer: jpg });
      expect.unreachable("Should refuse install when valid Avatar already exists");
    } catch (error) {
      expect(error).toBeInstanceOf(InputError);
      expect((error as InputError).code).toBe("AVATAR_ALREADY_EXISTS");
    }

    // Existing avatar and IDENTITY.md must remain completely untouched
    expect(fs.readFileSync(path.join(root, "assets", "existing.png"))).toEqual(png);
    expect(fs.readFileSync(path.join(root, "IDENTITY.md"), "utf8")).toBe(originalIdentity);
  });

  it("rejects path traversal filenames, invalid image bytes, and symlinked assets directory", () => {
    fs.writeFileSync(path.join(root, "IDENTITY.md"), "- Name: Stella\n- Avatar:\n", "utf8");

    expect(() =>
      installBootstrapAvatar({ workspaceRoot: root, imageBuffer: png, fileNameBase: "../escape" }),
    ).toThrow("Invalid bootstrap avatar filename");

    expect(() =>
      installBootstrapAvatar({ workspaceRoot: root, imageBuffer: Buffer.from("not an image") }),
    ).toThrow("valid JPEG, PNG, or WebP");

    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "stella-bootstrap-outside-"));
    try {
      fs.symlinkSync(outside, path.join(root, "assets"), "junction");
      expect(() => installBootstrapAvatar({ workspaceRoot: root, imageBuffer: png })).toThrow(
        "real directory",
      );
      expect(fs.readdirSync(outside)).toEqual([]);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it("backfills omitted seed fields and style_constraints from persona/PERSONA_PROFILE.md", () => {
    const prompt = buildBootstrapAvatarPrompt(
      {},
      {
        found: true,
        display_name: "Stella",
        age: "26",
        gender: "Female",
        aesthetic_bias: "柔和胶片光影",
        default_outing_style: "米色风衣",
        base_environment: "阳光客厅",
        home_city: "Hangzhou",
        style_constraints: ["不穿亮片", "清透自然妆容"],
      },
    );
    expect(prompt).toContain("26-year-old Female");
    expect(prompt).toContain("wearing 米色风衣");
    expect(prompt).toContain("阳光客厅 (Hangzhou)");
    expect(prompt).toContain("photography aesthetic: 柔和胶片光影");
    expect(prompt).toContain("style constraints: 不穿亮片; 清透自然妆容");
  });

  it("allows text-to-image-only providers in bootstrap-prepare when edit is disabled", () => {
    fs.writeFileSync(path.join(root, "IDENTITY.md"), "- Name: Stella\n- Avatar:\n", "utf8");
    const t2iState: ChatState = {
      ...state,
      providers: [
        {
          id: "google",
          models: ["gemini-3-pro-image"],
          capabilities: {
            edit: { enabled: false },
            geometry: { resolutions: ["1K", "2K"], aspectRatios: ["3:4"] },
          },
        },
      ],
    };
    const prepared = prepareBootstrapAvatar(
      { schemaVersion: 1, agentId: "stella", avatar_prompt_seed: sampleSeed },
      t2iState,
    );
    expect(prepared.ok).toBe(true);
    expect(prepared.toolInput.resolution).toBe("2K");
  });

  it("allows replacing an existing valid Avatar when forceOverwrite is true while preserving IDENTITY.md", () => {
    fs.mkdirSync(path.join(root, "assets"), { recursive: true });
    fs.writeFileSync(path.join(root, "assets", "existing.png"), png);
    fs.writeFileSync(
      path.join(root, "IDENTITY.md"),
      "- Name: Stella\n- Avatar: ./assets/existing.png\n- City: Hangzhou\n",
      "utf8",
    );

    const prepared = prepareBootstrapAvatar(
      { schemaVersion: 1, agentId: "stella", avatar_prompt_seed: sampleSeed, forceOverwrite: true },
      state,
    );
    expect(prepared.ok).toBe(true);

    const generated = path.join(root, "new-avatar.jpg");
    fs.writeFileSync(generated, jpg);
    const committed = commitBootstrapAvatar(state.agents[0], {
      schemaVersion: 1,
      agentId: "stella",
      sourceImagePath: generated,
      forceOverwrite: true,
    });
    expect(committed.avatarRelativePath).toBe("./assets/avatar-main.jpg");
    expect(fs.readFileSync(path.join(root, "assets", "avatar-main.jpg"))).toEqual(jpg);
    expect(fs.readFileSync(path.join(root, "IDENTITY.md"), "utf8")).toBe(
      "- Name: Stella\n- Avatar: ./assets/avatar-main.jpg\n- City: Hangzhou\n",
    );
  });

  it("rejects invalid bootstrap-prepare and bootstrap-commit requests and symlinked IDENTITY.md", () => {
    fs.writeFileSync(path.join(root, "IDENTITY.md"), "- Name: Stella\n- Avatar:\n", "utf8");

    expect(() =>
      prepareBootstrapAvatar(
        { schemaVersion: 1, agentId: "stella", avatar_prompt_seed: sampleSeed, extra: true } as never,
        state,
      ),
    ).toThrow(InputError);
    expect(() =>
      prepareBootstrapAvatar(
        { schemaVersion: 1, agentId: "stella", avatar_prompt_seed: sampleSeed, resolution: "8K" as never },
        state,
      ),
    ).toThrow(InputError);
    expect(() =>
      prepareBootstrapAvatar(
        { schemaVersion: 1, agentId: "stella", avatar_prompt_seed: sampleSeed, aspectRatio: "wide" },
        state,
      ),
    ).toThrow(InputError);

    const generated = path.join(root, "gen.png");
    fs.writeFileSync(generated, png);
    expect(() =>
      commitBootstrapAvatar(state.agents[0], {
        schemaVersion: 1,
        agentId: "other",
        sourceImagePath: generated,
      }),
    ).toThrow(InputError);
    expect(() =>
      commitBootstrapAvatar(state.agents[0], {
        schemaVersion: 1,
        agentId: "stella",
        sourceImagePath: generated,
        extra: true,
      } as never),
    ).toThrow(InputError);
    expect(() =>
      commitBootstrapAvatar(state.agents[0], {
        schemaVersion: 1,
        agentId: "stella",
        sourceImagePath: path.join(root, "missing.png"),
      }),
    ).toThrow("unreadable or invalid");

    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "stella-id-outside-"));
    try {
      const outsideId = path.join(outside, "IDENTITY.md");
      fs.writeFileSync(outsideId, "- Name: Outside\n- Avatar:\n", "utf8");
      fs.unlinkSync(path.join(root, "IDENTITY.md"));
      try {
        fs.symlinkSync(outsideId, path.join(root, "IDENTITY.md"), "file");
        expect(() => installBootstrapAvatar({ workspaceRoot: root, imageBuffer: png })).toThrow(
          "regular file",
        );
      } catch (err) {
        // Windows without Developer Mode/admin privilege may refuse file symlinks (EPERM).
        if ((err as NodeJS.ErrnoException).code !== "EPERM") throw err;
      }
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});
