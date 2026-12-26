import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import {
  AGENT_ID,
  InputError,
  RESOLUTIONS,
  prepareImageRequest,
  resolveImageModelPreparation,
  type ImagePreparationHost,
  type ImageProvider,
  type ImageRequest,
  type Resolution,
} from "./plugin";
import {
  buildBootstrapAvatarPrompt,
  hasValidAvatar,
  installBootstrapAvatar,
  type AvatarPromptSeed,
} from "./avatars";
import { inspectImage, isPathInside } from "./images";
import { MissingConfigPathError, readAgentLocations, runOpenClawJson, type AgentLocation } from "./native-cli";
import { readPersonaVisualStyle, type PersonaVisualStyle } from "./persona-style";

export type SelfiePromptMode = "mirror" | "direct" | "third_person";
export type SceneContextKind = "home" | "outing" | "exercise";

const SELFIE_MODES: readonly SelfiePromptMode[] = ["mirror", "direct", "third_person"];
const SCENE_KINDS: readonly SceneContextKind[] = ["home", "outing", "exercise"];

export interface TimelineSceneContext {
  selfie_ready?: {
    location?: string;
    activity?: string;
    appearance?: string;
    emotion?: string;
    time_of_day?: string;
  };
  scene?: {
    city?: string;
    calendar_date?: string;
    local_timestamp?: string;
    timezone?: string;
    location_props?: string[];
    lighting_hint?: string;
    framing_hint?: string;
    activity_mode?: string;
    environment_mood?: string;
    social_context?: string;
  };
}

export interface ComposeSelfiePromptInput {
  mode?: SelfiePromptMode;
  explicitContext?: string;
  explicitLocation?: string;
  explicitOutfit?: string;
  timeline?: TimelineSceneContext | null;
  personaStyle?: PersonaVisualStyle | null;
  sceneKind?: SceneContextKind;
  fallbackContext?: string;
  skipPersonaOverlay?: boolean;
}

export interface ChatRequest extends ImageRequest {
  agentId: string;
  caption?: string;
  mode?: SelfiePromptMode;
  sparse?: boolean;
  sceneKind?: SceneContextKind;
  timeline?: TimelineSceneContext;
  timelineActiveScene?: string;
  skipPersonaOverlay?: boolean;
}

export interface BootstrapPrepareRequest {
  schemaVersion: 1;
  agentId: string;
  avatar_prompt_seed: AvatarPromptSeed;
  resolution?: Resolution;
  aspectRatio?: string;
  caption?: string;
  forceOverwrite?: boolean;
}

export interface BootstrapCommitRequest {
  schemaVersion: 1;
  agentId: string;
  sourceImagePath: string;
  fileNameBase?: string;
  forceOverwrite?: boolean;
}

export interface ChatState {
  agents: AgentLocation[];
  skills: unknown;
  providers: ImageProvider[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function optionalStringList(value: unknown, label: string): readonly string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new InputError("CONFIG_INVALID", `Unsupported native image provider inventory: ${label}.`);
  }
  return value;
}

export function parseProviderInventory(value: unknown): ImageProvider[] {
  const items = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.providers)
      ? value.providers
      : undefined;
  if (!items) throw new InputError("CONFIG_INVALID", "Unsupported native image provider inventory.");
  const providers: ImageProvider[] = [];
  for (const item of items) {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id) {
      throw new InputError("CONFIG_INVALID", "Unsupported native image provider inventory.");
    }
    if (Object.hasOwn(item, "available") && item.available !== true) continue;
    if (Object.hasOwn(item, "configured") && item.configured !== true) continue;
    if (
      !isRecord(item.capabilities) ||
      !isRecord(item.capabilities.edit) ||
      typeof item.capabilities.edit.enabled !== "boolean"
    ) {
      throw new InputError("CONFIG_INVALID", "Unsupported native image provider inventory.");
    }
    const edit = item.capabilities.edit;
    const enabled = edit.enabled;
    const maxInputImages = edit.maxInputImages;
    const supportsResolution = edit.supportsResolution;
    const supportsAspectRatio = edit.supportsAspectRatio;
    if (
      typeof enabled !== "boolean" ||
      (maxInputImages !== undefined && (typeof maxInputImages !== "number" || !Number.isInteger(maxInputImages))) ||
      (supportsResolution !== undefined && typeof supportsResolution !== "boolean") ||
      (supportsAspectRatio !== undefined && typeof supportsAspectRatio !== "boolean")
    ) {
      throw new InputError("CONFIG_INVALID", "Unsupported native image provider inventory.");
    }
    const geometry =
      item.capabilities.geometry === undefined
        ? undefined
        : isRecord(item.capabilities.geometry)
          ? {
              aspectRatios: optionalStringList(item.capabilities.geometry.aspectRatios, "aspectRatios"),
              resolutions: optionalStringList(item.capabilities.geometry.resolutions, "resolutions"),
            }
          : undefined;
    if (item.capabilities.geometry !== undefined && !geometry) {
      throw new InputError("CONFIG_INVALID", "Unsupported native image provider inventory.");
    }
    providers.push({
      id: item.id,
      models: optionalStringList(item.models, "models"),
      capabilities: {
        edit: {
          enabled,
          ...(maxInputImages !== undefined ? { maxInputImages } : {}),
          ...(supportsResolution !== undefined ? { supportsResolution } : {}),
          ...(supportsAspectRatio !== undefined ? { supportsAspectRatio } : {}),
        },
        ...(geometry ? { geometry } : {}),
      },
    });
  }
  return providers;
}

export async function readChatState(agentId: string): Promise<ChatState> {
  const agents = await readAgentLocations();
  if (!agents.some((a) => a.id === agentId)) {
    throw new InputError("AGENT_NOT_FOUND", "The current conversation Agent does not exist.");
  }
  const [skills, inventory] = await Promise.all([
    runOpenClawJson(["config", "get", "skills", "--json"]).catch((error) => {
      if (error instanceof MissingConfigPathError) return {};
      throw error;
    }),
    runOpenClawJson(["infer", "image", "providers", "--agent", agentId, "--json"]),
  ]);
  return { agents, skills, providers: parseProviderInventory(inventory) };
}

/**
 * Parse Her v3.0 injected `[TIMELINE_ACTIVE_SCENE] ... [/TIMELINE_ACTIVE_SCENE]` block
 * into a TimelineSceneContext for direct reuse without an extra timeline_resolve call.
 */
export function parseTimelineActiveScene(text: string): TimelineSceneContext | null {
  if (typeof text !== "string" || !text.trim()) return null;
  const match = text.match(/\[TIMELINE_ACTIVE_SCENE\]([\s\S]*?)\[\/TIMELINE_ACTIVE_SCENE\]/);
  if (!match) return null;

  const selfieReady: NonNullable<TimelineSceneContext["selfie_ready"]> = {};
  const scene: NonNullable<TimelineSceneContext["scene"]> = {};

  for (const segment of match[1].split("|")) {
    const idx = segment.indexOf("=");
    if (idx <= 0) continue;
    const key = segment.slice(0, idx).trim().toLowerCase();
    const val = segment.slice(idx + 1).trim();
    if (!val) continue;

    if (key === "location") selfieReady.location = val;
    else if (key === "activity") selfieReady.activity = val;
    else if (key === "appearance") selfieReady.appearance = val;
    else if (key === "emotion") selfieReady.emotion = val;
    else if (key === "time_of_day") selfieReady.time_of_day = val;
    else if (key === "lighting") scene.lighting_hint = val;
    else if (key === "framing") scene.framing_hint = val;
    else if (key === "city") scene.city = val;
    else if (key === "props") {
      const props = val
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      if (props.length > 0) scene.location_props = props;
    }
  }

  const hasSelfieFields = Object.keys(selfieReady).length > 0;
  const hasSceneFields = Object.keys(scene).length > 0;
  if (!hasSelfieFields && !hasSceneFields) return null;

  return {
    ...(hasSelfieFields ? { selfie_ready: selfieReady } : {}),
    ...(hasSceneFields ? { scene } : {}),
  };
}

export function hasUsableTimelineVisualScene(ctx: TimelineSceneContext | null | undefined): boolean {
  if (!ctx?.selfie_ready) return false;
  return Boolean(
    cleanText(ctx.selfie_ready.location) &&
      cleanText(ctx.selfie_ready.activity) &&
      cleanText(ctx.selfie_ready.appearance),
  );
}

/**
 * Non-destructively overlay aesthetic_bias and style_constraints from PERSONA_PROFILE.md
 * onto an existing prompt without modifying or removing any explicit user or timeline content.
 */
export function applyPersonaStyleOverlay(
  prompt: string,
  personaStyle: PersonaVisualStyle | null | undefined,
): string {
  if (!personaStyle?.found) return prompt;
  const additions: string[] = [];
  const bias = cleanText(personaStyle.aesthetic_bias);
  if (bias && !prompt.includes(bias)) {
    additions.push(`aesthetic: ${bias}`);
  }
  const missingConstraints = personaStyle.style_constraints
    .map((item) => item.trim())
    .filter((item) => item && !prompt.includes(item));
  if (missingConstraints.length > 0) {
    additions.push(`style constraints: ${missingConstraints.join("; ")}`);
  }
  if (additions.length === 0) return prompt;
  const trimmed = prompt.trim();
  const separator = /[.!?。！？]$/.test(trimmed) ? " " : ", ";
  return `${trimmed}${separator}${additions.join(", ")}.`;
}

function selectPersonaDefaultOutfit(
  personaStyle: PersonaVisualStyle | null | undefined,
  sceneKind: SceneContextKind,
): string | undefined {
  if (!personaStyle?.found) return undefined;
  if (sceneKind === "exercise") {
    return (
      cleanText(personaStyle.default_exercise_style) ??
      cleanText(personaStyle.default_outing_style) ??
      cleanText(personaStyle.default_home_style)
    );
  }
  if (sceneKind === "outing") {
    return (
      cleanText(personaStyle.default_outing_style) ??
      cleanText(personaStyle.default_home_style)
    );
  }
  return (
    cleanText(personaStyle.default_home_style) ??
    cleanText(personaStyle.default_outing_style)
  );
}

const WRAPPED_SELFIE_TEMPLATE_PATTERNS: readonly RegExp[] = [
  /^a mirror selfie of this person\b/i,
  /^a first-person front-camera pov selfie of this person\b/i,
  /^a natural third-person photo of this person\b/i,
];

export function isWrappedSelfieTemplate(prompt: string): boolean {
  const trimmed = prompt.trim();
  return WRAPPED_SELFIE_TEMPLATE_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function wrapModeTemplate(mode: SelfiePromptMode, context: string): string {
  if (mode === "direct") {
    return `A first-person front-camera POV selfie of this person taken at arm's length, ${context}, close-up to chest-up framing, looking directly into the lens, no phone or selfie-taking hand visible in frame.`;
  }
  if (mode === "third_person") {
    return `A natural third-person photo of this person, ${context}, natural composition, not a selfie.`;
  }
  return `A mirror selfie of this person, ${context}, showing full body reflection.`;
}

/**
 * Compose a selfie prompt with strict 4-level priority:
 * 1. Explicit user requirements (explicitContext / explicitLocation / explicitOutfit)
 * 2. Active timeline scene (result.consumption.{selfie_ready, scene} or [TIMELINE_ACTIVE_SCENE])
 * 3. PERSONA_PROFILE.md visual & aesthetic priors (aesthetic_bias, style_constraints, default outfit, base_environment)
 * 4. Generic fallback
 */
export function composeSelfiePrompt(input: ComposeSelfiePromptInput): string {
  const mode: SelfiePromptMode = input.mode ?? "mirror";
  const sceneKind: SceneContextKind = input.sceneKind ?? "home";
  const personaStyle = input.personaStyle?.found ? input.personaStyle : null;

  const explicitContext = cleanText(input.explicitContext);
  const explicitLocation = cleanText(input.explicitLocation);
  const explicitOutfit = cleanText(input.explicitOutfit);
  const hasExplicit = Boolean(explicitContext || explicitLocation || explicitOutfit);

  const sr = input.timeline?.selfie_ready;
  const sc = input.timeline?.scene;
  const timelineLocation = cleanText(sr?.location);
  const timelineActivity = cleanText(sr?.activity);
  const timelineOutfit = cleanText(sr?.appearance);
  const timelineEmotion = cleanText(sr?.emotion);
  const timelineTimeOfDay = cleanText(sr?.time_of_day);
  const timelineCity = cleanText(sc?.city);
  const timelineTimestamp = cleanText(sc?.local_timestamp) ?? cleanText(sc?.calendar_date);
  const timelineProps = (sc?.location_props ?? []).map((p) => p.trim()).filter(Boolean);
  const timelineLighting = cleanText(sc?.lighting_hint);
  const timelineFraming = cleanText(sc?.framing_hint);
  const timelineMood = cleanText(sc?.environment_mood);
  const timelineSocial = cleanText(sc?.social_context);
  const hasTimeline = Boolean(
    timelineLocation ||
      timelineActivity ||
      timelineOutfit ||
      timelineEmotion ||
      timelineTimeOfDay ||
      timelineLighting ||
      timelineFraming ||
      timelineProps.length > 0 ||
      timelineMood,
  );

  const parts: string[] = [];

  // Level 1: User explicit requirements always come first.
  if (explicitContext) parts.push(explicitContext);

  // Resolve location: L1 > L2 > L3 (only use L3 base_environment when no explicitContext overrides the scene)
  const resolvedLocation =
    explicitLocation ??
    timelineLocation ??
    (!explicitContext
      ? cleanText(personaStyle?.base_environment) ??
        (cleanText(personaStyle?.home_city) ? `in ${cleanText(personaStyle?.home_city)}` : undefined)
      : undefined);

  // Resolve outfit: L1 > L2 > L3 (only use L3 default outfit when no explicitContext overrides the scene)
  const resolvedOutfit =
    explicitOutfit ??
    timelineOutfit ??
    (!explicitContext ? selectPersonaDefaultOutfit(personaStyle, sceneKind) : undefined);

  // Level 2: Timeline activity & scene details (never overriding L1)
  if (!explicitContext && timelineActivity && resolvedLocation) {
    parts.push(`${timelineActivity} at ${resolvedLocation}`);
  } else {
    if (!explicitContext && timelineActivity) parts.push(timelineActivity);
    if (resolvedLocation) {
      parts.push(resolvedLocation.startsWith("in ") || resolvedLocation.startsWith("at ") ? resolvedLocation : `at ${resolvedLocation}`);
    }
  }

  if (resolvedOutfit) {
    parts.push(`wearing ${resolvedOutfit}`);
  }

  if (hasTimeline) {
    if (timelineEmotion) parts.push(`with a ${timelineEmotion} expression`);
    if (timelineTimeOfDay) parts.push(`${timelineTimeOfDay} atmosphere`);
    if (timelineCity && timelineTimestamp) parts.push(`in ${timelineCity} (${timelineTimestamp})`);
    else if (timelineCity) parts.push(`in ${timelineCity}`);
    if (timelineProps.length > 0) parts.push(`details: ${timelineProps.join(", ")}`);
    if (timelineLighting) parts.push(`lighting: ${timelineLighting}`);
    if (timelineFraming) parts.push(`framing: ${timelineFraming}`);
    if (timelineMood) parts.push(`mood: ${timelineMood}`);
    if (timelineSocial) parts.push(`social context: ${timelineSocial}`);
  }

  // Level 3: PERSONA_PROFILE aesthetic_bias, style_constraints & appearance_priority
  if (personaStyle) {
    const appearancePriority = cleanText(personaStyle.appearance_priority);
    if (!hasExplicit && !hasTimeline && appearancePriority) {
      parts.push(`appearance focus: ${appearancePriority}`);
    }
    if (input.skipPersonaOverlay !== true) {
      const aestheticBias = cleanText(personaStyle.aesthetic_bias);
      if (aestheticBias) {
        parts.push(`aesthetic: ${aestheticBias}`);
      }
      if (personaStyle.style_constraints.length > 0) {
        parts.push(`style constraints: ${personaStyle.style_constraints.join("; ")}`);
      }
    }
  }

  // Level 4: Generic fallback only when L1, L2, and L3 produced no scene content
  if (parts.length === 0) {
    parts.push(cleanText(input.fallbackContext) ?? "in a natural everyday setting, relaxed expression");
  }

  return wrapModeTemplate(mode, parts.join(", "));
}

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

function host(state: ChatState): ImagePreparationHost<{ skills: unknown }> {
  return {
    config: { skills: state.skills },
    runtime: {
      agent: {
        resolveAgentWorkspaceDir: (_cfg, id) => state.agents.find((a) => a.id === id)!.workspace,
        resolveAgentDir: (_cfg, id) => state.agents.find((a) => a.id === id)!.agentDir,
      },
      imageGeneration: {
        listProviders: () => state.providers,
      },
    },
  };
}

export function prepareChat(request: ChatRequest, state: ChatState) {
  if (
    !request ||
    typeof request.agentId !== "string" ||
    !request.agentId ||
    (request.caption !== undefined && typeof request.caption !== "string")
  ) {
    throw new InputError("INPUT_INVALID", "Specify the actual conversation Agent and an optional text caption.");
  }
  if (request.mode !== undefined && !SELFIE_MODES.includes(request.mode)) {
    throw new InputError("INPUT_INVALID", "Invalid selfie mode.");
  }
  if (request.sceneKind !== undefined && !SCENE_KINDS.includes(request.sceneKind)) {
    throw new InputError("INPUT_INVALID", "Invalid scene kind.");
  }
  if (request.sparse !== undefined && typeof request.sparse !== "boolean") {
    throw new InputError("INPUT_INVALID", "sparse must be a boolean.");
  }
  if (request.timeline !== undefined && !isRecord(request.timeline)) {
    throw new InputError("INPUT_INVALID", "timeline must be an object.");
  }
  if (request.timelineActiveScene !== undefined && typeof request.timelineActiveScene !== "string") {
    throw new InputError("INPUT_INVALID", "timelineActiveScene must be a string.");
  }
  if (request.skipPersonaOverlay !== undefined && typeof request.skipPersonaOverlay !== "boolean") {
    throw new InputError("INPUT_INVALID", "skipPersonaOverlay must be a boolean.");
  }

  const {
    caption,
    mode,
    sparse,
    sceneKind,
    timeline,
    timelineActiveScene,
    skipPersonaOverlay,
    ...imageRequest
  } = request;
  const prepared = prepareImageRequest(
    host(state),
    { listAgentIds: () => state.agents.map((a) => a.id), onWarning: (m) => console.error(m) },
    imageRequest,
  );

  const personaStyle = readPersonaVisualStyle(prepared.workspace);
  const resolvedTimeline =
    timeline ?? (timelineActiveScene ? parseTimelineActiveScene(timelineActiveScene) : null);

  let finalPrompt = prepared.params.prompt;
  if (
    sparse === true ||
    (resolvedTimeline !== null && !isWrappedSelfieTemplate(prepared.params.prompt))
  ) {
    finalPrompt = composeSelfiePrompt({
      mode: mode ?? "mirror",
      explicitContext: sparse ? undefined : prepared.params.prompt,
      timeline: resolvedTimeline,
      personaStyle,
      sceneKind: sceneKind ?? "home",
      skipPersonaOverlay,
    });
  } else if (personaStyle.found && skipPersonaOverlay !== true) {
    finalPrompt = applyPersonaStyleOverlay(prepared.params.prompt, personaStyle);
  }

  const root = scratchRoot(prepared.workspace, true);
  const id = randomUUID();
  const directory = fs.mkdtempSync(path.join(root, `${id}-`));
  const token = path.basename(directory);
  const createdFiles: string[] = [];
  const writeSnapshot = (name: string, data: Buffer | string) => {
    checkedDirectory(prepared.workspace, directory);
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
    const files = prepared.params.inputImages.map((image, index) => {
      const name = `ref-${index}${inspectImage(image.buffer).extension}`;
      writeSnapshot(name, image.buffer);
      return name;
    });
    writeSnapshot(
      "manifest.json",
      JSON.stringify({ schemaVersion: 1, kind: "stella-reference-snapshot", agentId: request.agentId, token, files }),
    );
    const { modelOverride, count, resolution, aspectRatio } = prepared.params;
    return {
      schemaVersion: 1,
      ok: true,
      agentId: request.agentId,
      referenceToken: token,
      toolInput: {
        model: modelOverride,
        prompt: finalPrompt,
        count,
        images: files.map((name) => path.join(directory, name)),
        ...(resolution !== undefined ? { resolution } : {}),
        ...(aspectRatio ? { aspectRatio } : {}),
      },
      ...(caption !== undefined ? { caption } : {}),
    };
  } catch (error) {
    // Try every owned file, including partial references/manifest, without masking the original error.
    let cleanupFailed = false;
    for (const name of createdFiles) {
      try {
        checkedDirectory(prepared.workspace, directory);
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
      checkedDirectory(prepared.workspace, directory);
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

export function prepareBootstrapAvatar(request: BootstrapPrepareRequest, state: ChatState) {
  if (!isRecord(request)) {
    throw new InputError("INPUT_INVALID", "Invalid bootstrap avatar request.");
  }
  const allowed = [
    "schemaVersion",
    "agentId",
    "avatar_prompt_seed",
    "resolution",
    "aspectRatio",
    "caption",
    "forceOverwrite",
  ];
  if (
    Object.keys(request).some((key) => !allowed.includes(key)) ||
    request.schemaVersion !== 1 ||
    typeof request.agentId !== "string" ||
    !AGENT_ID.test(request.agentId) ||
    !isRecord(request.avatar_prompt_seed) ||
    (request.resolution !== undefined &&
      (typeof request.resolution !== "string" || !(RESOLUTIONS as readonly string[]).includes(request.resolution))) ||
    (request.aspectRatio !== undefined &&
      (typeof request.aspectRatio !== "string" || !/^\d+:\d+$/.test(request.aspectRatio))) ||
    (request.caption !== undefined && typeof request.caption !== "string") ||
    (request.forceOverwrite !== undefined && typeof request.forceOverwrite !== "boolean")
  ) {
    throw new InputError(
      "INPUT_INVALID",
      "Use a v1 bootstrap-prepare request with agentId, avatar_prompt_seed, and optional resolution/aspectRatio/caption.",
    );
  }

  const { workspace, config, effectiveResolution } = resolveImageModelPreparation(
    host(state),
    { listAgentIds: () => state.agents.map((a) => a.id), onWarning: (m) => console.error(m) },
    {
      agentId: request.agentId,
      resolution: request.resolution,
      aspectRatio: request.aspectRatio,
      requireEdit: false,
    },
  );

  if (hasValidAvatar(workspace) && request.forceOverwrite !== true) {
    throw new InputError(
      "AVATAR_ALREADY_EXISTS",
      "IDENTITY.md already has a valid Avatar; refusing to overwrite existing persona avatar.",
    );
  }

  const personaStyle = readPersonaVisualStyle(workspace);
  const prompt = buildBootstrapAvatarPrompt(request.avatar_prompt_seed as AvatarPromptSeed, personaStyle);

  return {
    schemaVersion: 1,
    ok: true,
    mode: "bootstrap" as const,
    agentId: request.agentId,
    toolInput: {
      model: config.model,
      prompt,
      count: 1,
      ...(effectiveResolution !== undefined ? { resolution: effectiveResolution } : {}),
      ...(request.aspectRatio !== undefined ? { aspectRatio: request.aspectRatio } : {}),
    },
    ...(request.caption !== undefined ? { caption: request.caption } : {}),
  };
}

export function commitBootstrapAvatar(agent: AgentLocation, request: BootstrapCommitRequest) {
  if (!isRecord(request)) {
    throw new InputError("INPUT_INVALID", "Invalid bootstrap commit request.");
  }
  const allowed = ["schemaVersion", "agentId", "sourceImagePath", "fileNameBase", "forceOverwrite"];
  if (
    Object.keys(request).some((key) => !allowed.includes(key)) ||
    request.schemaVersion !== 1 ||
    typeof request.agentId !== "string" ||
    request.agentId !== agent.id ||
    typeof request.sourceImagePath !== "string" ||
    !request.sourceImagePath.trim() ||
    (request.fileNameBase !== undefined && typeof request.fileNameBase !== "string") ||
    (request.forceOverwrite !== undefined && typeof request.forceOverwrite !== "boolean")
  ) {
    throw new InputError(
      "INPUT_INVALID",
      "Use a v1 bootstrap-commit request with matching agentId and sourceImagePath.",
    );
  }

  const installed = installBootstrapAvatar({
    workspaceRoot: agent.workspace,
    sourceImagePath: request.sourceImagePath,
    fileNameBase: request.fileNameBase,
    forceOverwrite: request.forceOverwrite,
  });

  return {
    schemaVersion: 1,
    ok: true,
    mode: "bootstrap" as const,
    agentId: agent.id,
    ...installed,
  };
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
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  } catch {
    throw new InputError("INPUT_INVALID", "Invalid reference manifest file.");
  }
  const files =
    isRecord(parsed) &&
    parsed.kind === "stella-reference-snapshot" &&
    parsed.schemaVersion === 1 &&
    parsed.agentId === agent.id &&
    parsed.token === token &&
    Array.isArray(parsed.files) &&
    parsed.files.length >= 1 &&
    parsed.files.length <= 16 &&
    parsed.files.every((name): name is string => typeof name === "string" && /^ref-(?:[0-9]|1[0-5])\.(jpg|png|webp)$/.test(name))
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
