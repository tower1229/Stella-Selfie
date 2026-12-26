import * as fs from "node:fs";
import * as path from "node:path";
import { isPathInside } from "./images";

const PROFILE_RELATIVE_PATH = path.join("persona", "PERSONA_PROFILE.md");
const MAX_PROFILE_BYTES = 1024 * 1024;

type SupportedSectionName = "meta" | "identity" | "soul" | "appearance_tendencies";
type ParsedValue = string | string[];
type ParsedSection = Record<string, ParsedValue>;

const SECTION_NAME_MAP: Record<string, SupportedSectionName | undefined> = {
  meta: "meta",
  identity: "identity",
  soul: "soul",
  "appearance tendencies": "appearance_tendencies",
};

export interface PersonaVisualStyle {
  found: boolean;
  home_city?: string;
  display_name?: string;
  age?: string;
  gender?: string;
  life_stage?: string;
  base_environment?: string;
  aesthetic_bias?: string;
  default_home_style?: string;
  default_outing_style?: string;
  default_exercise_style?: string;
  style_constraints: string[];
  appearance_priority?: string;
}

function createEmptyPersonaVisualStyle(): PersonaVisualStyle {
  return { found: false, style_constraints: [] };
}

function normalizeSectionHeading(raw: string): SupportedSectionName | undefined {
  return SECTION_NAME_MAP[raw.trim().toLowerCase()];
}

function normalizeEntryKey(raw: string): string {
  return raw
    .trim()
    .replace(/^\*{1,2}/, "")
    .replace(/\*{1,2}$/, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
}

function parseInlineValue(raw: string): ParsedValue {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "[]") return "";
  const arrayMatch = trimmed.match(/^\[(.*)\]$/);
  if (!arrayMatch) return trimmed;
  return arrayMatch[1]
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function parseYamlBlock(yamlText: string): ParsedSection {
  const entries: ParsedSection = {};
  const lines = yamlText.split(/\r?\n/);
  let currentListKey: string | null = null;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\t/g, "  ");
    if (!line.trim()) continue;

    const listMatch = line.match(/^\s{2,}-\s+(.+)$/);
    if (listMatch && currentListKey) {
      const current = Array.isArray(entries[currentListKey]) ? (entries[currentListKey] as string[]) : [];
      const item = listMatch[1].trim();
      if (item) current.push(item);
      entries[currentListKey] = current;
      continue;
    }

    const scalarMatch = line.match(/^([A-Za-z0-9_ -]+):\s*(.*)$/);
    if (!scalarMatch) {
      currentListKey = null;
      continue;
    }

    const key = normalizeEntryKey(scalarMatch[1]);
    const rawValue = scalarMatch[2];
    if (!rawValue.trim()) {
      entries[key] = [];
      currentListKey = key;
      continue;
    }
    entries[key] = parseInlineValue(rawValue);
    currentListKey = null;
  }

  return entries;
}

function parseStructuredSection(lines: string[]): ParsedSection {
  const entries: ParsedSection = {};
  let pendingListKey: string | null = null;
  let activeFenceLines: string[] | null = null;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\t/g, "  ");
    if (/^```/.test(line.trim())) {
      if (activeFenceLines) {
        Object.assign(entries, parseYamlBlock(activeFenceLines.join("\n")));
        activeFenceLines = null;
      } else {
        activeFenceLines = [];
      }
      pendingListKey = null;
      continue;
    }
    if (activeFenceLines) {
      activeFenceLines.push(line);
      continue;
    }

    if (!line.trim()) continue;

    const nestedListMatch = line.match(/^\s{2,}[-*]\s+(.+)$/);
    if (pendingListKey && nestedListMatch) {
      const current = Array.isArray(entries[pendingListKey]) ? (entries[pendingListKey] as string[]) : [];
      const item = nestedListMatch[1].trim();
      if (item) current.push(item);
      entries[pendingListKey] = current;
      continue;
    }
    if (nestedListMatch) {
      continue;
    }

    const bulletMatch = line.match(/^\s*[-*]\s+(?:\*{1,2})?([^:*]+?)(?:\*{1,2})?:\*{0,2}\s*(.*)$/);
    if (!bulletMatch) {
      pendingListKey = null;
      continue;
    }

    const key = normalizeEntryKey(bulletMatch[1]);
    const rawValue = bulletMatch[2];
    if (!rawValue.trim()) {
      entries[key] = [];
      pendingListKey = key;
      continue;
    }

    entries[key] = parseInlineValue(rawValue);
    pendingListKey = null;
  }

  return entries;
}

function extractScalar(section: ParsedSection | undefined, key: string): string | undefined {
  if (!section) return undefined;
  const value = section[key];
  if (value === undefined) return undefined;
  if (Array.isArray(value)) {
    const joined = value.map((item) => item.trim()).filter(Boolean).join(", ");
    return joined || undefined;
  }
  const trimmed = value.trim();
  return trimmed && trimmed !== "[]" ? trimmed : undefined;
}

function extractStringList(section: ParsedSection | undefined, key: string): string[] {
  if (!section) return [];
  const value = section[key];
  if (value === undefined) return [];
  const rawList = Array.isArray(value)
    ? value
    : value.trim() && value.trim() !== "[]"
      ? [value.trim()]
      : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of rawList) {
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function parsePersonaVisualStyle(markdown: string): PersonaVisualStyle {
  if (typeof markdown !== "string" || !markdown.trim()) {
    return createEmptyPersonaVisualStyle();
  }

  const sections: Partial<Record<SupportedSectionName, ParsedSection>> = {};
  const lines = markdown.split(/\r?\n/);
  let currentSection: SupportedSectionName | undefined;
  let buffer: string[] = [];

  const flush = () => {
    if (!currentSection) return;
    sections[currentSection] = parseStructuredSection(buffer);
    buffer = [];
  };

  for (const line of lines) {
    const headingMatch = line.match(/^##\s+(.+)$/);
    if (headingMatch) {
      flush();
      currentSection = normalizeSectionHeading(headingMatch[1]);
      buffer = [];
      continue;
    }
    if (currentSection) {
      buffer.push(line);
    }
  }
  flush();

  const meta = sections.meta;
  const identity = sections.identity;
  const soul = sections.soul;
  const appearance = sections.appearance_tendencies;

  const home_city = extractScalar(meta, "home_city");
  const display_name = extractScalar(identity, "display_name");
  const age = extractScalar(identity, "age");
  const gender = extractScalar(identity, "gender");
  const life_stage = extractScalar(identity, "life_stage");
  const base_environment = extractScalar(identity, "base_environment");
  const aesthetic_bias = extractScalar(soul, "aesthetic_bias");
  const default_home_style = extractScalar(appearance, "default_home_style");
  const default_outing_style = extractScalar(appearance, "default_outing_style");
  const default_exercise_style = extractScalar(appearance, "default_exercise_style");
  const style_constraints = extractStringList(appearance, "style_constraints");
  const appearance_priority = extractScalar(appearance, "appearance_priority");

  return {
    found: true,
    ...(home_city !== undefined ? { home_city } : {}),
    ...(display_name !== undefined ? { display_name } : {}),
    ...(age !== undefined ? { age } : {}),
    ...(gender !== undefined ? { gender } : {}),
    ...(life_stage !== undefined ? { life_stage } : {}),
    ...(base_environment !== undefined ? { base_environment } : {}),
    ...(aesthetic_bias !== undefined ? { aesthetic_bias } : {}),
    ...(default_home_style !== undefined ? { default_home_style } : {}),
    ...(default_outing_style !== undefined ? { default_outing_style } : {}),
    ...(default_exercise_style !== undefined ? { default_exercise_style } : {}),
    style_constraints,
    ...(appearance_priority !== undefined ? { appearance_priority } : {}),
  };
}

export function readPersonaVisualStyle(workspaceRoot: string): PersonaVisualStyle {
  try {
    if (!workspaceRoot || typeof workspaceRoot !== "string") {
      return createEmptyPersonaVisualStyle();
    }
    const realWorkspace = fs.realpathSync(workspaceRoot);
    const profilePath = path.join(realWorkspace, PROFILE_RELATIVE_PATH);
    if (!fs.existsSync(profilePath)) {
      return createEmptyPersonaVisualStyle();
    }
    const realFile = fs.realpathSync(profilePath);
    if (!isPathInside(realWorkspace, realFile)) {
      return createEmptyPersonaVisualStyle();
    }
    const stat = fs.statSync(realFile);
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_PROFILE_BYTES) {
      return createEmptyPersonaVisualStyle();
    }
    const content = fs.readFileSync(realFile, "utf8");
    return parsePersonaVisualStyle(content);
  } catch {
    return createEmptyPersonaVisualStyle();
  }
}

export function hasPersonaVisualHints(style: PersonaVisualStyle | null | undefined): boolean {
  if (!style?.found) return false;
  return Boolean(
    style.aesthetic_bias ||
      style.default_home_style ||
      style.default_outing_style ||
      style.default_exercise_style ||
      style.style_constraints.length > 0 ||
      style.appearance_priority ||
      style.base_environment ||
      style.home_city,
  );
}
