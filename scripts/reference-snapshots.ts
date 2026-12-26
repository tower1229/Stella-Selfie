import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { InputError } from "./errors";
import { inspectImage, isPathInside, MAX_REFERENCE_IMAGES } from "./images";
import type { AgentLocation } from "./native-cli";
import type { ImageAsset } from "./plugin";

function checkedDirectory(workspace: string, directory: string): string {
  if (fs.lstatSync(directory).isSymbolicLink() || !fs.statSync(directory).isDirectory()) {
    throw new InputError("CONFIG_INVALID", "Reference scratch directories must be real directories.");
  }
  const real = fs.realpathSync(directory);
  if (!isPathInside(workspace, real)) {
    throw new InputError("CONFIG_INVALID", "Reference scratch path leaves the Agent workspace.");
  }
  return real;
}

function scratchRoot(workspace: string, create: boolean) {
  let current = fs.realpathSync(workspace);
  for (const segment of ["stella-selfie", ".references"]) {
    current = path.join(current, segment);
    if (create) {
      try {
        fs.mkdirSync(current, { mode: 0o700 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    checkedDirectory(workspace, current);
  }
  return current;
}

export function createReferenceSnapshot(workspace: string, agentId: string, inputImages: readonly ImageAsset[]) {
  const root = scratchRoot(workspace, true);
  const id = randomUUID();
  const directory = fs.mkdtempSync(path.join(root, `${id}-`));
  const token = path.basename(directory);
  const createdFiles: string[] = [];
  const writeSnapshot = (name: string, data: Buffer | string) => {
    checkedDirectory(workspace, directory);
    const fd = fs.openSync(path.join(directory, name), "wx", 0o600);
    // Register ownership before writing: writeFileSync can fail after a partial write.
    createdFiles.push(name);
    try {
      fs.writeFileSync(fd, data);
    } catch (error) {
      try {
        fs.closeSync(fd);
      } catch {
        /* Preserve the original write failure. */
      }
      throw error;
    }
    fs.closeSync(fd);
  };
  try {
    const files = inputImages.map((image, index) => {
      const name = `ref-${index}${inspectImage(image.buffer).extension}`;
      writeSnapshot(name, image.buffer);
      return name;
    });
    writeSnapshot(
      "manifest.json",
      JSON.stringify({ schemaVersion: 1, kind: "stella-reference-snapshot", agentId, token, files }),
    );
    return { referenceToken: token, images: files.map((name) => path.join(directory, name)) };
  } catch (error) {
    // Try every owned file, including partial references/manifest, without masking the original error.
    let cleanupFailed = false;
    for (const name of createdFiles) {
      try {
        checkedDirectory(workspace, directory);
        const file = path.join(directory, name);
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink() || !isPathInside(directory, fs.realpathSync(file))) {
          throw new Error("Reference file changed during cleanup.");
        }
        fs.unlinkSync(file);
      } catch (cleanupError) {
        if ((cleanupError as NodeJS.ErrnoException).code !== "ENOENT") cleanupFailed = true;
      }
    }
    try {
      checkedDirectory(workspace, directory);
      if (fs.readdirSync(directory).length === 0) fs.rmdirSync(directory);
      else cleanupFailed = true;
    } catch {
      cleanupFailed = true;
    }
    if (cleanupFailed) {
      console.error(
        `[stella] Warning: Input scratch cleanup incomplete at ${JSON.stringify(directory)}; explicit cleanup is required.`,
      );
    }
    throw error;
  }
}

export function releaseReferences(agent: AgentLocation, token: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-[A-Za-z0-9]{6}$/.test(token)) {
    throw new InputError("INPUT_INVALID", "Invalid reference token.");
  }
  const workspace = fs.realpathSync(agent.workspace);
  const directory = path.join(scratchRoot(workspace, false), token);
  if (!fs.existsSync(directory)) return { schemaVersion: 1, ok: true, released: false };
  checkedDirectory(workspace, directory);
  const manifestFile = path.join(directory, "manifest.json");
  const manifestStat = fs.lstatSync(manifestFile);
  if (!manifestStat.isFile() || manifestStat.isSymbolicLink() || manifestStat.size > 8192) {
    throw new InputError("INPUT_INVALID", "Invalid reference manifest file.");
  }
  let parsed: Record<string, unknown> | null;
  try {
    parsed = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  } catch {
    throw new InputError("INPUT_INVALID", "Invalid reference manifest file.");
  }
  const files =
    typeof parsed === "object" && parsed !== null &&
    parsed.kind === "stella-reference-snapshot" &&
    parsed.schemaVersion === 1 &&
    parsed.agentId === agent.id &&
    parsed.token === token &&
    Array.isArray(parsed.files) &&
    parsed.files.length >= 1 &&
    parsed.files.length <= MAX_REFERENCE_IMAGES &&
    parsed.files.every((name, index): name is string =>
      typeof name === "string" && name.startsWith(`ref-${index}.`) && /^ref-\d+\.(jpg|png|webp)$/.test(name))
      ? parsed.files
      : undefined;
  if (!files || fs.readdirSync(directory).some((name) => name !== "manifest.json" && !files.includes(name))) {
    throw new InputError("INPUT_INVALID", "Reference manifest does not match this Agent or contains unexpected files.");
  }
  for (const name of [...files, "manifest.json"]) {
    checkedDirectory(workspace, directory);
    const file = path.join(directory, name);
    if (!fs.existsSync(file)) continue;
    if (fs.lstatSync(file).isSymbolicLink() || !isPathInside(directory, fs.realpathSync(file))) {
      throw new InputError("INPUT_INVALID", "Reference file changed during cleanup.");
    }
    fs.unlinkSync(file);
  }
  fs.rmdirSync(directory);
  return { schemaVersion: 1, ok: true, released: true };
}
