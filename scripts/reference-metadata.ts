import { crc32 } from "node:zlib";

function invalid(): never {
  throw new Error("Invalid image container");
}

type OmitRecord = (start: number, end: number) => void;

// Entropy data may contain stuffed FF bytes and restart markers. Metadata can
// occur between scans of a progressive JPEG, so continue through the real EOI.
function jpeg(data: Buffer, omit: OmitRecord) {
  let pos = 2;
  let scan = false;
  let sawScan = false;
  while (pos < data.length) {
    const start = scan ? data.indexOf(0xff, pos) : pos;
    if (start < 0 || data[start] !== 0xff) invalid();
    pos = start + 1;
    while (data[pos] === 0xff) pos++;
    const marker = data[pos++];
    if (scan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    if (marker === 0xd9) {
      if (!sawScan || pos !== data.length) invalid();
      return;
    }
    if (pos + 2 > data.length || marker === 0xd8) invalid();
    const length = data.readUInt16BE(pos);
    if (length < 2 || pos + length > data.length) invalid();
    pos += length;
    scan = marker === 0xda;
    if (scan) sawScan = true;
    if (marker === 0xe1 || marker === 0xed || marker === 0xfe) omit(start, pos);
  }
  invalid();
}

function png(data: Buffer, omit: OmitRecord) {
  let pixels = false;
  for (let pos = 8; pos + 12 <= data.length;) {
    const length = data.readUInt32BE(pos);
    const end = pos + 12 + length;
    if (end > data.length || crc32(data.subarray(pos + 4, end - 4)) !== data.readUInt32BE(end - 4)) invalid();
    const tag = data.toString("latin1", pos + 4, pos + 8);
    if (tag === "IHDR" && (length !== 13 || pos !== 8)) invalid();
    if (tag === "IDAT" && length > 0) pixels = true;
    if (["eXIf", "tEXt", "zTXt", "iTXt"].includes(tag)) omit(pos, end);
    if (tag === "IEND") {
      if (!pixels || length !== 0 || end !== data.length) invalid();
      return;
    }
    pos = end;
  }
  invalid();
}

function webp(data: Buffer, omit: OmitRecord) {
  if (data.readUInt32LE(4) !== data.length - 8) invalid();
  let pixels = false;
  for (let pos = 12; pos < data.length;) {
    if (pos + 8 > data.length) invalid();
    const length = data.readUInt32LE(pos + 4);
    const end = pos + 8 + length + (length % 2);
    if (end > data.length) invalid();
    const tag = data.toString("latin1", pos, pos + 4);
    if (tag === "VP8X" && (pos !== 12 || length !== 10)) invalid();
    if (["VP8 ", "VP8L", "ANMF"].includes(tag) && length > 0) pixels = true;
    if (tag === "EXIF" || tag === "XMP ") omit(pos, end);
    pos = end;
  }
  if (!pixels) invalid();
}

// Check framing even when a decoder would tolerate a truncated or appended file.
// Only reference images lose metadata. Never mutate the provider or workspace bytes.
export function checkedImageBytes(data: Buffer, mimeType: string, purpose: "reference" | "output") {
  let clean: Buffer | undefined;
  let offset = 0;
  let written = 0;
  const omit = (start: number, end: number) => {
    if (purpose === "output") return;
    clean ??= Buffer.alloc(data.length);
    written += data.copy(clean, written, offset, start);
    offset = end;
  };
  if (mimeType === "image/png") png(data, omit);
  else if (mimeType === "image/jpeg") jpeg(data, omit);
  else if (mimeType === "image/webp") webp(data, omit);
  else if (purpose === "reference") invalid();
  if (!clean) return data;
  written += data.copy(clean, written, offset);
  const result = clean.subarray(0, written);
  if (mimeType === "image/webp") {
    result.writeUInt32LE(result.length - 8, 4);
    if (result.toString("latin1", 12, 16) === "VP8X") result[20] &= ~0x0c;
  }
  return result;
}
