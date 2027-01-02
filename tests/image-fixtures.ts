import { crc32 } from "node:zlib";
import samples from "./image-fixtures.json";

// Real, single-pixel fixtures. Each can be decoded by the supported OpenClaw runtimes.
export const png = Buffer.from(samples.png, "base64");
export const jpeg = Buffer.from(samples.jpeg, "base64");
export const webp = Buffer.from(samples.webp, "base64");

const exif = Buffer.concat([Buffer.from([0, 0, 0, 3]), Buffer.from("eXIfGPS"), Buffer.alloc(4)]);
exif.writeUInt32BE(crc32(exif.subarray(4, -4)), exif.length - 4);
export const pngWithGps = Buffer.concat([png.subarray(0, 33), exif, png.subarray(33)]);

// The offline host probe exercises the actual decoder. Unit tests control its timing and errors.
export function testMedia() {
  return { resizeToJpeg: async () => jpeg };
}
