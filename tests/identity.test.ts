import * as path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseIdentity } from "../scripts/identity";
// identity.ts preserves the fs module's existing import spelling.
vi.mock("fs", () => ({ existsSync: vi.fn(), readFileSync: vi.fn() }));
import * as legacyFs from "fs";
describe("Agent identity fields", () => {
  const workspace = path.resolve("identity-fixture");
  beforeEach(() => { vi.mocked(legacyFs.existsSync).mockReturnValue(true); });
  it.each(["Avatar: assets/main.png", "- **Avatar:** assets/main.png", "- **Avatar**: assets/main.png", "* **Avatar:** assets/main.png"])("preserves accepted field syntax: %s", line => {
    vi.mocked(legacyFs.readFileSync).mockReturnValue(`${line}\nAvatarsDir: avatars\n`);
    expect(parseIdentity(workspace)).toEqual({ avatar: path.resolve(workspace, "assets/main.png"), avatarsDir: path.resolve(workspace, "avatars") });
  });
  it("keeps absolute paths and ignores retired URL-only fields", () => {
    const avatar = path.resolve("external/main.png");
    vi.mocked(legacyFs.readFileSync).mockReturnValue(`Avatar: ${avatar}\nAvatarsURLs: https://example.com/ref.png\n`);
    expect(parseIdentity(workspace)).toEqual({ avatar, avatarsDir: null });
  });
  it("keeps literal hashes in image paths and strips trailing comments", () => {
    const avatar = path.resolve("#photos/avatar#1.png");
    vi.mocked(legacyFs.readFileSync).mockReturnValue(`Avatar: ${avatar} # main\nAvatarsDir: images#2 # extras\n`);
    expect(parseIdentity(workspace)).toEqual({ avatar, avatarsDir: path.resolve(workspace, "images#2") });
    vi.mocked(legacyFs.readFileSync).mockReturnValue("- **Avatar:** # choose an image\n");
    expect(parseIdentity(workspace).avatar).toBeNull();
  });
  it.each([
    ["Avatar", "Avatar: first.png\n- **Avatar:** second.png"],
    ["Avatar", "- Avatar:\r\n* **Avatar**: assets/main.png"],
    ["AvatarsDir", "AvatarsDir: avatars\n- AvatarsDir: extras"],
  ])("rejects duplicate %s declarations including blank placeholders", (key, content) => {
    vi.mocked(legacyFs.readFileSync).mockReturnValue(content);
    expect(() => parseIdentity(workspace)).toThrow(`Duplicate ${key} in IDENTITY.md`);
  });
  it("reports missing fields to the caller and fails for missing identity", () => {
    vi.mocked(legacyFs.readFileSync).mockReturnValue("Name: Stella\n");
    expect(parseIdentity(workspace)).toEqual({ avatar: null, avatarsDir: null });
    vi.mocked(legacyFs.existsSync).mockReturnValue(false);
    expect(() => parseIdentity(workspace)).toThrow("IDENTITY.md not found");
  });
});
