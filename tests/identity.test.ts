import * as path from "node:path";
import * as fs from "node:fs";
import * as os from "node:os";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { parseIdentity } from "../scripts/identity";
describe("Agent identity fields", () => {
  let workspace: string;
  const file = () => path.join(workspace, "IDENTITY.md");
  const write = (text: string) => fs.writeFileSync(file(), text);
  beforeEach(() => { workspace = fs.mkdtempSync(path.join(os.tmpdir(), "stella-id-")); });
  afterEach(() => fs.rmSync(workspace, { recursive: true, force: true }));
  it("ignores fenced examples and stops before reading oversized files", () => {
    write("~~~md\nAvatar: fake.png\n~~~\nAvatar: assets/real.png");
    expect(parseIdentity(workspace).avatar).toBe(path.join(workspace, "assets", "real.png"));
    const prefix = "Avatar: assets/头像.png\n";
    write(prefix + "N".repeat(1024 * 1024 - Buffer.byteLength(prefix)));
    expect(parseIdentity(workspace).avatar).toBe(path.join(workspace, "assets", "头像.png"));
    fs.appendFileSync(file(), " ");
    expect(() => parseIdentity(workspace)).toThrow("Invalid identity file");
  });
  it.each(["Avatar: assets/main.png", "- **Avatar:** assets/main.png", "- **Avatar**: assets/main.png", "* **Avatar:** assets/main.png"])("preserves accepted field syntax: %s", line => {
    write(`${line}\nAvatarsDir: avatars\n`);
    expect(parseIdentity(workspace)).toEqual({ avatar: path.resolve(workspace, "assets/main.png"), avatarsDir: path.resolve(workspace, "avatars") });
  });
  it("ignores disabled references, nested examples and fences inside comments", () => {
    const hidden = [
      "<!-- disabled", "Avatar: assets/disabled.png", "AvatarsDir: avatars", "~~~", "-->",
      "    Avatar: assets/indented.png", "\t- AvatarsDir: extras",
      "> Avatar: quoted.jpg", "~~~md", "<!--", "Avatar: hidden.png", "~~~",
    ].join("\r\n");
    write(hidden);
    expect(parseIdentity(workspace)).toEqual({ avatar: null, avatarsDir: null });
    write(hidden + "\r\n- Avatar: assets/active.png\r\n<!--\r\nAvatar: ignored.jpg");
    expect(parseIdentity(workspace)).toEqual({ avatar: path.join(workspace, "assets", "active.png"), avatarsDir: null });
    write("Avatar: assets/active.png <!-- disabled? -->");
    expect(() => parseIdentity(workspace)).toThrow(/Ambiguous/);
  });
  it("never activates hidden fields after an ambiguous nested comment", () => {
    write("<!-- disabled\n<!-- old -->\nAvatar: assets/private.png\n-->");
    expect(() => parseIdentity(workspace)).toThrow(/Ambiguous/);
  });
  it("keeps absolute paths and ignores retired URL-only fields", () => {
    const avatar = path.resolve("external/main.png");
    write(`Avatar: ${avatar}\nAvatarsURLs: https://example.com/ref.png\n`);
    expect(parseIdentity(workspace)).toEqual({ avatar, avatarsDir: null });
  });
  it("keeps literal hashes in image paths and strips trailing comments", () => {
    const avatar = path.resolve("#photos/avatar#1.png");
    write(`Avatar: ${avatar} # main\nAvatarsDir: images#2 # extras\n`);
    expect(parseIdentity(workspace)).toEqual({ avatar, avatarsDir: path.resolve(workspace, "images#2") });
    write("- **Avatar:** # choose an image\n");
    expect(parseIdentity(workspace).avatar).toBeNull();
  });
  it.each([
    ["Avatar", "Avatar: first.png\n- **Avatar:** second.png"],
    ["Avatar", "- Avatar:\r\n* **Avatar**: assets/main.png"],
    ["AvatarsDir", "AvatarsDir: avatars\n- AvatarsDir: extras"],
  ])("rejects duplicate %s declarations including blank placeholders", (key, content) => {
    write(content);
    expect(() => parseIdentity(workspace)).toThrow(`Duplicate ${key} in IDENTITY.md`);
  });
  it("reports missing fields to the caller and fails for missing identity", () => {
    write("Name: Stella\n");
    expect(parseIdentity(workspace)).toEqual({ avatar: null, avatarsDir: null });
    fs.unlinkSync(file());
    expect(() => parseIdentity(workspace)).toThrow("IDENTITY.md not found");
  });
});
