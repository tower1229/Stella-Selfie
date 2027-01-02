import * as fs from "fs";
import * as path from "path";
import { InputError } from "./errors";

const MAX_IDENTITY_BYTES = 1024 * 1024;

export interface IdentityConfig {
  avatar: string | null;
  avatarsDir: string | null;
}

/**
 * Resolve a path from IDENTITY.md relative to the workspace root.
 * Absolute paths are returned as-is.
 */
function resolvePath(value: string, workspaceRoot: string): string {
  if (path.isAbsolute(value)) {
    return value;
  }
  return path.resolve(workspaceRoot, value);
}

/**
 * Parse a single key: value line from IDENTITY.md.
 * Supports plain `Key: value` as well as Markdown list+bold variants:
 *   - **Key:** value
 *   - **Key**: value
 *   * **Key:** value
 * Returns null if the line doesn't match.
 */
function parseLine(line: string): [string, string] | null {
  const match = line.match(
    /^(?:[-*]\s*)?(?:\*{1,2})?([A-Za-z][A-Za-z0-9_]*)\*{0,2}:\*{0,2}(.*)$/
  );
  if (!match?.[1] || match[2] === undefined) return null;
  // A hash inside a path is literal. Only a whitespace-separated hash starts a comment.
  const value = match[2].replace(/\s#.*$/, "").trim();
  return [match[1], value];
}

// A declaration is active only on a top-level line outside examples and comments.
function* declarations(content: string) {
  let fence = "";
  let comment = false;
  for (const line of content.split(/\r\n?|\n/)) {
    if (fence) {
      const end = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/)?.[1];
      if (end?.startsWith(fence)) fence = "";
      continue;
    }
    if (!comment) {
      if (/^(?: {4}|\t)/.test(line)) continue;
      const start = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
      if (start) {
        fence = start;
        continue;
      }
    }
    if (comment || line.includes("<!--")) {
      if (!comment) {
        const field = parseLine(line.slice(0, line.indexOf("<!--")))?.[0];
        if (field === "Avatar" || field === "AvatarsDir") {
          throw new InputError("IDENTITY_UNREADABLE", "Ambiguous image declaration. Put comments on separate lines.");
        }
      }
      for (const token of line.matchAll(/<!--|-->/g)) {
        const opening = token[0] === "<!--";
        if (opening === comment) throw new InputError("IDENTITY_UNREADABLE", "Ambiguous nested comment in IDENTITY.md.");
        comment = opening;
      }
      continue;
    }
    const entry = parseLine(line);
    if (entry && (entry[0] === "Avatar" || entry[0] === "AvatarsDir")) yield entry;
  }
}

/**
 * Read and parse IDENTITY.md from the OpenClaw workspace.
 * Returns resolved absolute paths for Avatar and AvatarsDir.
 */
export function parseIdentity(
  workspaceRoot: string
): IdentityConfig {
  const identityPath = path.join(workspaceRoot, "IDENTITY.md");

  const stat = fs.lstatSync(identityPath, { throwIfNoEntry: false });
  if (!stat) throw new Error("IDENTITY.md not found");
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > MAX_IDENTITY_BYTES) throw new Error("Invalid identity file");
  const fd = fs.openSync(identityPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  let content: string;
  try {
    const current = fs.fstatSync(fd);
    if (current.dev !== stat.dev || current.ino !== stat.ino) throw new Error("Identity file changed");
    const data = Buffer.alloc(stat.size + 1);
    if (fs.readSync(fd, data, 0, data.length, 0) !== stat.size) throw new Error("Identity file changed");
    content = new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(0, stat.size));
  } finally {
    fs.closeSync(fd);
  }
  const fields = new Map<string, string>();
  for (const [key, value] of declarations(content)) {
    // A blank placeholder plus a populated entry is still ambiguous to editors.
    if (fields.has(key)) {
      throw new InputError("IDENTITY_UNREADABLE", `Duplicate ${key} in IDENTITY.md. Keep only one ${key} line.`);
    }
    fields.set(key, value);
  }

  const avatar = fields.get("Avatar");
  const avatarsDir = fields.get("AvatarsDir");
  return {
    avatar: avatar ? resolvePath(avatar, workspaceRoot) : null,
    avatarsDir: avatarsDir ? resolvePath(avatarsDir, workspaceRoot) : null,
  };
}
