import * as fs from "fs";
import * as path from "path";
import { checkedImageBytes } from "./reference-metadata";

export const MAX_REFERENCE_IMAGES = 16;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

// Signatures only select the container checks. Both public entry points also decode the pixels.
function detectImageMime(data: Buffer): string {
  if (data.length >= 24 && data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) &&
      data.toString("latin1", 12, 16) === "IHDR" && data.readUInt32BE(16) > 0 && data.readUInt32BE(20) > 0) {
    return "image/png";
  }
  if (data.length >= 4 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return "image/jpeg";
  }
  if (data.length >= 16 && data.toString("latin1", 0, 4) === "RIFF" &&
      data.toString("latin1", 8, 12) === "WEBP" && ["VP8 ", "VP8L", "VP8X"].includes(data.toString("latin1", 12, 16))) {
    return "image/webp";
  }
  if (data.length >= 14 && data.at(-1) === 0x3b && ["GIF87a", "GIF89a"].includes(data.toString("latin1", 0, 6))) {
    return "image/gif";
  }
  if (data.length >= 16 && data.toString("latin1", 4, 8) === "ftyp" &&
      ["avif", "avis"].includes(data.toString("latin1", 8, 12))) {
    return "image/avif";
  }
  throw new Error("Unrecognized image content");
}

export interface ImageMedia {
  resizeToJpeg(options: { buffer: Buffer; maxSide: number; quality: number }): Promise<Buffer>;
}

/** Decode locally via the public host API. Only the checked full-resolution bytes leave this boundary. */
async function decodeImage(media: ImageMedia, data: Buffer, mimeType: string, purpose: "reference" | "output") {
  const buffer = checkedImageBytes(data, mimeType, purpose);
  const sample = await media.resizeToJpeg({ buffer, maxSide: 1, quality: 75 });
  if (!Buffer.isBuffer(sample) || !sample.length) throw new Error("Image did not decode");
  return { buffer, mimeType };
}

export async function validateOutputImage(media: ImageMedia, image: { buffer: Buffer; mimeType: string }) {
  // Snapshot before awaiting the host. Native output limits are separate from the reference cap.
  const data = Buffer.from(image.buffer);
  const mimeType = detectImageMime(data);
  if (mimeType !== image.mimeType) throw new Error("Image MIME mismatch");
  return decodeImage(media, data, mimeType, "output");
}

export function isPathInside(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function readImageFile(filePath: string, allowedRoots: string[]) {
  const real = fs.realpathSync(filePath);
  const checkRoot = () => {
    if (!allowedRoots.some((root) => isPathInside(root, real))) {
      throw new Error("Avatar is outside the authorized image directories");
    }
    if (fs.realpathSync(filePath) !== real) throw new Error("Image path changed during validation");
  };
  checkRoot();
  const fd = fs.openSync(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    checkRoot();
    const stat = fs.fstatSync(fd);
    const current = fs.statSync(real);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > MAX_IMAGE_BYTES ||
        stat.dev !== current.dev || stat.ino !== current.ino) {
      throw new Error("Image must be a regular file no larger than 20 MiB");
    }
    // Bounded reads also handle a file growing after fstat without unbounded allocation.
    const buffer = Buffer.alloc(stat.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const read = fs.readSync(fd, buffer, length, buffer.length - length, null);
      if (read === 0) break;
      length += read;
    }
    if (length !== stat.size) throw new Error("Image size changed during validation");
    return buffer.subarray(0, length);
  } finally {
    fs.closeSync(fd);
  }
}

export async function readReferenceImage(filePath: string, allowedRoots: string[] | undefined, media: ImageMedia) {
  if (!allowedRoots?.length) throw new Error("Explicit Agent reference authorization is required.");
  if (![".jpg", ".jpeg", ".png", ".webp"].includes(path.extname(filePath).toLowerCase())) {
    throw new Error("Avatar must use jpg, jpeg, png or webp format");
  }
  const data = readImageFile(filePath, allowedRoots);
  const mimeType = detectImageMime(data);
  if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) throw new Error("Unsupported avatar image format");
  return decodeImage(media, data, mimeType, "reference");
}
