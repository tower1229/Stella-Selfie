import * as fs from "fs";
import * as path from "path";
import { randomUUID } from "crypto";
import { inspectImage, isPathInside, readImageFile, readReferenceImage } from "./images";
import { parseIdentity } from "./identity";
import { InputError } from "./errors";
import type { PersonaVisualStyle } from "./persona-style";

const SUPPORTED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const ALLOWED_AVATAR_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const SAFE_FILENAME_BASE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

interface FileWithTime {
  filePath: string;
  time: number;
}

function toPosixPath(p: string): string {
  // Normalize for consistent downstream handling across platforms (tests, logs, consumers)
  return p.replace(/\\/g, "/");
}

/**
 * Get the best available creation/modification time for a file.
 * Priority: birthtime > mtime > ctime
 */
function getFileTime(stat: fs.Stats): number {
  const birthtime = stat.birthtimeMs;
  const mtime = stat.mtimeMs;
  const ctime = stat.ctimeMs;

  // birthtime is 0 or equal to epoch on some systems (Linux ext4 without birth time support)
  if (birthtime && birthtime > 0) {
    return birthtime;
  }
  if (mtime && mtime > 0) {
    return mtime;
  }
  return ctime;
}

/**
 * Resolve a file path to its real path, returning null on error.
 */
function safeRealpath(filePath: string): string | null {
  try {
    return fs.realpathSync(filePath);
  } catch {
    return null;
  }
}

/**
 * Select reference avatar images based on IDENTITY.md config.
 *
 * Logic:
 * 1. If Avatar exists, add it as first entry
 * 2. If AvatarBlendEnabled, scan AvatarsDir for supported image files
 * 3. Sort by file time descending, take up to AvatarMaxRefs total
 * 4. Deduplicate by realpath, keeping Avatar at position 0
 * 5. Warn (don't throw) if AvatarsDir is missing or unreadable
 */
export interface SelectedReference {
  filePath: string;
  buffer: Buffer;
  mimeType: string;
}

export function selectAvatars(options: {
  avatar: string | null;
  avatarsDir: string | null;
  avatarMaxRefs: number;
  avatarBlendEnabled: boolean;
  allowedRoots?: string[];
  onWarning?: (message: string) => void;
}): SelectedReference[] {
  const { avatar, avatarsDir, avatarMaxRefs, avatarBlendEnabled } = options;
  const warn = options.onWarning ?? console.warn;

  const seenRealpaths = new Set<string>();
  const result: SelectedReference[] = [];

  // Add primary Avatar first
  if (avatar) {
    if (fs.existsSync(avatar)) {
      try {
        const image = readReferenceImage(avatar, options.allowedRoots);
        const real = safeRealpath(avatar);
        if (real) {
          seenRealpaths.add(real);
          result.push({ filePath: toPosixPath(avatar), buffer: image.data, mimeType: image.mimeType });
        }
      } catch (err) {
        warn(`[stella] Warning: Invalid Avatar: ${(err as Error).message}`);
      }
    } else {
      warn(`[stella] Warning: Avatar not found: ${avatar}`);
    }
  }

  // Scan AvatarsDir if blending is enabled
  if (avatarBlendEnabled && avatarsDir) {
    if (!fs.existsSync(avatarsDir)) {
      warn(`[stella] Warning: AvatarsDir not found: ${avatarsDir}`);
    } else {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(avatarsDir, { withFileTypes: true });
      } catch (err) {
        warn(
          `[stella] Warning: Cannot read AvatarsDir: ${avatarsDir} — ${(err as Error).message}`
        );
        entries = [];
      }

      const candidates: FileWithTime[] = [];

      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (!SUPPORTED_EXTENSIONS.has(ext)) continue;

        // Use POSIX-style paths for consistent behavior across platforms.
        // Node on Windows accepts forward slashes in most filesystem APIs.
        const filePath = toPosixPath(path.join(avatarsDir, entry.name));
        try {
          const stat = fs.statSync(filePath);
          candidates.push({ filePath, time: getFileTime(stat) });
        } catch {
          // Skip unreadable files silently
        }
      }

      // Sort newest first
      candidates.sort((a, b) => b.time - a.time || a.filePath.localeCompare(b.filePath));

      for (const candidate of candidates) {
        if (result.length >= avatarMaxRefs) break;

        const real = safeRealpath(candidate.filePath);
        if (!real || seenRealpaths.has(real)) continue;

        let image: ReturnType<typeof readReferenceImage>;
        try {
          image = readReferenceImage(candidate.filePath, options.allowedRoots);
        } catch (err) {
          warn(`[stella] Warning: Invalid reference image: ${(err as Error).message}`);
          continue;
        }

        seenRealpaths.add(real);
        result.push({ filePath: toPosixPath(candidate.filePath), buffer: image.data, mimeType: image.mimeType });
      }
    }
  }

  return result;
}

export interface AvatarPromptSeed {
  display_name?: string;
  age?: string;
  gender?: string;
  life_stage?: string;
  aesthetic_bias?: string;
  default_outing_style?: string;
  base_environment?: string;
  home_city?: string;
}

export interface InstallBootstrapAvatarOptions {
  workspaceRoot: string;
  imageBuffer?: Buffer;
  sourceImagePath?: string;
  fileNameBase?: string;
  forceOverwrite?: boolean;
}

export interface InstallBootstrapAvatarResult {
  avatarPath: string;
  avatarRelativePath: string;
  mimeType: string;
  identityPath: string;
  identityUpdated: boolean;
}

function cleanText(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

/**
 * Return true only when IDENTITY.md declares an Avatar path that currently exists
 * on disk and validates as a readable JPEG/PNG/WebP image.
 */
export function hasValidAvatar(workspaceRoot: string): boolean {
  try {
    const identityPath = path.join(workspaceRoot, "IDENTITY.md");
    if (!fs.existsSync(identityPath)) return false;
    const identity = parseIdentity(workspaceRoot);
    if (!identity.avatar || !fs.existsSync(identity.avatar)) return false;
    const image = readImageFile(identity.avatar);
    return ALLOWED_AVATAR_MIME_TYPES.has(image.mimeType);
  } catch {
    return false;
  }
}

/**
 * Build a canonical first-time reference portrait prompt from Zhuang-Yan's
 * avatar_prompt_seed (optionally backfilled from PERSONA_PROFILE.md).
 */
export function buildBootstrapAvatarPrompt(
  seed: AvatarPromptSeed,
  personaStyle?: PersonaVisualStyle | null,
): string {
  const displayName = cleanText(seed.display_name) ?? cleanText(personaStyle?.display_name);
  const age = cleanText(seed.age) ?? cleanText(personaStyle?.age);
  const gender = cleanText(seed.gender) ?? cleanText(personaStyle?.gender);
  const lifeStage = cleanText(seed.life_stage) ?? cleanText(personaStyle?.life_stage);
  const aestheticBias = cleanText(seed.aesthetic_bias) ?? cleanText(personaStyle?.aesthetic_bias);
  const defaultOutingStyle =
    cleanText(seed.default_outing_style) ?? cleanText(personaStyle?.default_outing_style);
  const baseEnvironment =
    cleanText(seed.base_environment) ?? cleanText(personaStyle?.base_environment);
  const homeCity = cleanText(seed.home_city) ?? cleanText(personaStyle?.home_city);
  const styleConstraints = personaStyle?.style_constraints ?? [];

  if (
    !displayName &&
    !age &&
    !gender &&
    !lifeStage &&
    !aestheticBias &&
    !defaultOutingStyle &&
    !baseEnvironment &&
    !homeCity
  ) {
    throw new InputError(
      "INPUT_INVALID",
      "Bootstrap avatar requires at least one descriptive field in avatar_prompt_seed.",
    );
  }

  const subjectParts: string[] = [];
  if (age) subjectParts.push(`${age}-year-old`);
  if (gender) subjectParts.push(gender);
  if (lifeStage) subjectParts.push(lifeStage.replace(/_/g, " "));
  const subjectDescription =
    subjectParts.length > 0 ? subjectParts.join(" ") : "authentic natural person";

  const clauses: string[] = [
    `A natural canonical reference portrait photograph of a ${subjectDescription}`,
    "clear unobstructed face looking naturally toward the camera",
    "head-and-shoulders to chest-up framing",
    "soft natural daylight and authentic skin texture",
  ];

  if (defaultOutingStyle) {
    clauses.push(`wearing ${defaultOutingStyle}`);
  }
  if (baseEnvironment && homeCity) {
    clauses.push(`set in ${baseEnvironment} (${homeCity})`);
  } else if (baseEnvironment) {
    clauses.push(`set in ${baseEnvironment}`);
  } else if (homeCity) {
    clauses.push(`in ${homeCity}`);
  }
  if (aestheticBias) {
    clauses.push(`photography aesthetic: ${aestheticBias}`);
  }
  if (styleConstraints.length > 0) {
    clauses.push(`style constraints: ${styleConstraints.join("; ")}`);
  }
  clauses.push("consistent identity anchor portrait, no text, no watermark");

  return `${clauses.join(", ")}.`;
}

const AVATAR_LINE_RE = /^(\s*(?:[-*]\s*)?(?:\*{1,2})?Avatar\*{0,2}:\*{0,2})(.*)$/;

/**
 * Surgically update ONLY the Avatar: line in IDENTITY.md.
 * Never alters, reorders, or removes any other line in the file.
 */
export function patchIdentityAvatarLine(content: string, avatarRelativePath: string): string {
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const hadTrailingNewline = content.endsWith("\n");
  const rawLines = content.split(/\r?\n/);
  const lines = hadTrailingNewline ? rawLines.slice(0, -1) : rawLines;

  let replaced = false;
  const nextLines = lines.map((line) => {
    if (replaced) return line;
    const match = line.match(AVATAR_LINE_RE);
    if (!match) return line;
    replaced = true;
    return `${match[1]} ${avatarRelativePath}`;
  });

  if (!replaced) {
    const usesBulletStyle = lines.some((line) => /^\s*[-*]\s+/.test(line));
    const avatarLine = usesBulletStyle
      ? `- Avatar: ${avatarRelativePath}`
      : `Avatar: ${avatarRelativePath}`;
    if (lines.length === 1 && lines[0] === "") {
      return `${avatarLine}${eol}`;
    }
    nextLines.push(avatarLine);
  }

  return `${nextLines.join(eol)}${hadTrailingNewline || !replaced ? eol : ""}`;
}

function sanitizeFileNameBase(rawBase: string | undefined): string {
  const candidate = (rawBase ?? "avatar-main").trim();
  if (!candidate || candidate.includes("\0") || candidate.includes("/") || candidate.includes("\\") || candidate.includes("..")) {
    throw new InputError("INPUT_INVALID", "Invalid bootstrap avatar filename.");
  }
  const stripped = candidate.replace(/\.(?:jpg|jpeg|png|webp)$/i, "");
  if (!SAFE_FILENAME_BASE.test(stripped) || stripped.includes("..")) {
    throw new InputError("INPUT_INVALID", "Invalid bootstrap avatar filename.");
  }
  return stripped;
}

function ensureRealAssetsDirectory(realWorkspace: string): string {
  const assetsDir = path.join(realWorkspace, "assets");
  if (!fs.existsSync(assetsDir)) {
    fs.mkdirSync(assetsDir);
  }
  const lstat = fs.lstatSync(assetsDir);
  if (lstat.isSymbolicLink() || !fs.statSync(assetsDir).isDirectory()) {
    throw new InputError(
      "CONFIG_INVALID",
      "Workspace assets directory must be a real directory inside the Agent workspace.",
    );
  }
  const assetsRealDir = fs.realpathSync(assetsDir);
  if (!isPathInside(realWorkspace, assetsRealDir)) {
    throw new InputError(
      "CONFIG_INVALID",
      "Workspace assets directory leaves the Agent workspace.",
    );
  }
  return assetsRealDir;
}

/**
 * Safely install a validated bootstrap avatar image into <workspace>/assets/
 * and surgically update ONLY the Avatar: line in IDENTITY.md.
 * Refuses to overwrite an existing valid Avatar unless forceOverwrite === true.
 */
export function installBootstrapAvatar(
  options: InstallBootstrapAvatarOptions,
): InstallBootstrapAvatarResult {
  let realWorkspace: string;
  try {
    realWorkspace = fs.realpathSync(options.workspaceRoot);
  } catch {
    throw new InputError("IDENTITY_UNREADABLE", "The bound Agent workspace is unavailable.");
  }

  if (hasValidAvatar(realWorkspace) && options.forceOverwrite !== true) {
    throw new InputError(
      "AVATAR_ALREADY_EXISTS",
      "IDENTITY.md already has a valid Avatar; refusing to overwrite existing persona avatar.",
    );
  }

  let bytes: Buffer;
  if (options.imageBuffer !== undefined) {
    if (!Buffer.isBuffer(options.imageBuffer)) {
      throw new InputError("INPUT_INVALID", "Bootstrap avatar imageBuffer must be a Buffer.");
    }
    bytes = options.imageBuffer;
  } else if (typeof options.sourceImagePath === "string" && options.sourceImagePath.trim()) {
    try {
      bytes = readImageFile(options.sourceImagePath).data;
    } catch {
      throw new InputError("INPUT_INVALID", "Bootstrap avatar source image is unreadable or invalid.");
    }
  } else {
    throw new InputError("INPUT_INVALID", "Provide imageBuffer or sourceImagePath for bootstrap avatar.");
  }

  let format: ReturnType<typeof inspectImage>;
  try {
    format = inspectImage(bytes);
  } catch {
    throw new InputError("INPUT_INVALID", "Bootstrap avatar must be a valid JPEG, PNG, or WebP image.");
  }
  if (!ALLOWED_AVATAR_MIME_TYPES.has(format.mimeType)) {
    throw new InputError("INPUT_INVALID", "Bootstrap avatar must be a valid JPEG, PNG, or WebP image.");
  }

  const safeBase = sanitizeFileNameBase(options.fileNameBase);
  const assetsRealDir = ensureRealAssetsDirectory(realWorkspace);
  const fileName = `${safeBase}${format.extension}`;
  const targetPath = path.join(assetsRealDir, fileName);
  if (!isPathInside(assetsRealDir, targetPath)) {
    throw new InputError("CONFIG_INVALID", "Bootstrap avatar target path leaves workspace assets.");
  }
  if (fs.existsSync(targetPath)) {
    const stat = fs.lstatSync(targetPath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new InputError("CONFIG_INVALID", "Bootstrap avatar target must be a regular file.");
    }
  }

  const tmpPath = path.join(assetsRealDir, `.${safeBase}-${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(tmpPath, bytes, { flag: "wx", mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);
  } catch (error) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Preserve original write/rename failure.
    }
    throw error;
  }

  const relativeAvatarPath = `./assets/${fileName}`;
  const identityPath = path.join(realWorkspace, "IDENTITY.md");
  if (fs.existsSync(identityPath)) {
    const idStat = fs.lstatSync(identityPath);
    if (idStat.isSymbolicLink() || !idStat.isFile() || !isPathInside(realWorkspace, fs.realpathSync(identityPath))) {
      throw new InputError("IDENTITY_UNREADABLE", "IDENTITY.md must be a regular file inside the Agent workspace.");
    }
    const existing = fs.readFileSync(identityPath, "utf-8");
    const updated = patchIdentityAvatarLine(existing, relativeAvatarPath);
    fs.writeFileSync(identityPath, updated, "utf-8");
  } else {
    fs.writeFileSync(identityPath, `- Avatar: ${relativeAvatarPath}\n`, "utf-8");
  }

  return {
    avatarPath: toPosixPath(targetPath),
    avatarRelativePath: relativeAvatarPath,
    mimeType: format.mimeType,
    identityPath: toPosixPath(identityPath),
    identityUpdated: true,
  };
}
