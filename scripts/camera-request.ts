import { InputError } from "./errors";
import { RESOLUTIONS, validText, type Resolution } from "./plugin";

const sources = ["creative", "current", "history", "previous"] as const;
export type Shot = {
  source: typeof sources[number]; prompt: string; scene_ref?: string;
  caption?: string; clue?: string; aspectRatio?: string; resolution?: Resolution;
  requiresMirror?: boolean;
};

export const cameraParameters = {
  type: "object", additionalProperties: false, required: ["source"],
  properties: {
    source: { type: "string", enum: sources, description: "creative for staging, current/history for an observed scene. previous alone looks up shots for free. To reframe an observed candidate use previous with a new prompt and fresh history reference." },
    prompt: { type: "string", minLength: 1, maxLength: 3200, description: "Your complete image prompt, sent as written. Choose the visual details, mood, pose, framing and light. Omit private background, tool names, IDs and paths." },
    scene_ref: { type: "string", maxLength: 256, description: "Fresh observation reference from this run. Required only for observed shots." },
    requiresMirror: { type: "boolean", description: "Set true only when an observed composition relies on a physical mirror." },
    resolution: { type: "string", enum: RESOLUTIONS },
    aspectRatio: { type: "string", pattern: "^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$" },
    caption: { type: "string", maxLength: 240, description: "Optional plain text in the original chat." },
    clue: { type: "string", description: "A few visual words to identify this shot later. Only the first 100 characters are retained. Omit private details." },
  },
};

function invalid(): never {
  throw new InputError("INPUT_INVALID", "请检查拍摄来源、创意与取景参数。");
}

export function parseRequest(raw: unknown): Shot | { source: "previous" } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Object.hasOwn(raw, "source")) invalid();
  for (const [key, value] of Object.entries(raw)) {
    if (!Object.hasOwn(cameraParameters.properties, key)) invalid();
    const spec = cameraParameters.properties[key as keyof typeof cameraParameters.properties];
    if (key === "clue") {
      if (typeof value !== "string") invalid();
    } else if (spec.type === "boolean") {
      if (typeof value !== "boolean") invalid();
    } else if (!validText(value, "maxLength" in spec ? spec.maxLength : 32) ||
        ("enum" in spec && !spec.enum.some(v => v === value))) invalid();
  }
  const r = raw as Shot;
  if (r.source === "previous" && Object.keys(r).length === 1) return { source: "previous" };
  if (!Object.hasOwn(r, "prompt") || (r.aspectRatio && !/^[1-9]\d{0,2}:[1-9]\d{0,2}$/.test(r.aspectRatio))) invalid();
  if (r.caption && !plainText(r.caption)) invalid();
  if (r.source === "creative") {
    if (r.scene_ref || r.requiresMirror) invalid();
  } else if (!r.scene_ref) {
    throw new InputError("SCENE_MISSING", "实景需要本轮读取的原观察，不能用想象或其他场景代替。");
  }
  // A lookup hint is dispensable. Its length cannot change the prompt or
  // prevent an otherwise valid capture. The public caption stays intact.
  const hint = r.clue && validText(r.clue, 3200) && plainText(r.clue) ? r.clue : r.caption;
  return { ...r, clue: hint ? Array.from(hint.trim()).slice(0, 100).join("") : undefined };
}

function plainText(text: string) {
  return !/[\r\n]/.test(text) && !text.includes("[[") && !text.toUpperCase().includes("MEDIA:");
}
