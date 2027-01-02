import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readReferenceImage } from "../scripts/images";

import { jpeg, png, pngWithGps, testMedia, webp } from "./image-fixtures";

const media = testMedia();
describe("reference authorization boundary", () => {
  let root: string, allowed: string, avatar: string;
  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stella-boundary-")));
    allowed = path.join(root, "avatars"); fs.mkdirSync(allowed);
    avatar = path.join(allowed, "main.png"); fs.writeFileSync(avatar, png);
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
  it("returns validated bytes only when an explicit Agent root authorizes them", async () => {
    expect((await readReferenceImage(avatar, [allowed], media)).buffer).toEqual(png);
    await expect(readReferenceImage(avatar, undefined, media)).rejects.toThrow("Explicit Agent");
  });
  it("never returns raw reference metadata or undecodable bytes to selection callers", async () => {
    fs.writeFileSync(avatar, pngWithGps);
    const sanitized = await readReferenceImage(avatar, [allowed], media);
    expect(sanitized).toEqual({ buffer: png, mimeType: "image/png" });
    expect(fs.readFileSync(avatar)).toEqual(pngWithGps);
    for (const invalid of [Buffer.from("ffd8ffd9", "hex"), png.subarray(0, -12), webp.subarray(0, -1)]) {
      fs.writeFileSync(avatar, invalid);
      await expect(readReferenceImage(avatar, [allowed], media)).rejects.toThrow();
    }
    fs.writeFileSync(avatar, jpeg);
    await expect(readReferenceImage(avatar, [allowed], { resizeToJpeg: async () => Buffer.alloc(0) })).rejects.toThrow();
  });
  it("rejects sibling-prefix directories and a valid image outside the authorized root", async () => {
    const sibling = path.join(root, "avatars-private"); fs.mkdirSync(sibling);
    const file = path.join(sibling, "private.png"); fs.writeFileSync(file, png);
    await expect(readReferenceImage(file, [allowed], media)).rejects.toThrow("outside");
  });
  it("rejects an outward directory junction, including after a previously valid read", async () => {
    const nested = path.join(allowed, "nested"); fs.mkdirSync(nested);
    const file = path.join(nested, "ref.png"); fs.writeFileSync(file, png);
    expect((await readReferenceImage(file, [allowed], media)).buffer).toEqual(png);
    const external = path.join(root, "private"); fs.mkdirSync(external); fs.writeFileSync(path.join(external, "ref.png"), png);
    fs.rmSync(nested, { recursive: true }); fs.symlinkSync(external, nested, "junction");
    await expect(readReferenceImage(file, [allowed], media)).rejects.toThrow("outside");
  });
  it("rejects forged extensions, disallowed reference formats, oversized and nonregular files", async () => {
    fs.writeFileSync(avatar, "private text");
    await expect(readReferenceImage(avatar, [allowed], media)).rejects.toThrow();
    const txt = path.join(allowed, "ref.txt"); fs.writeFileSync(txt, png);
    await expect(readReferenceImage(txt, [allowed], media)).rejects.toThrow("format");
    fs.truncateSync(avatar, 20 * 1024 * 1024 + 1);
    await expect(readReferenceImage(avatar, [allowed], media)).rejects.toThrow("20 MiB");
    const directory = path.join(allowed, "directory.png"); fs.mkdirSync(directory);
    await expect(readReferenceImage(directory, [allowed], media)).rejects.toThrow();
  });
});
