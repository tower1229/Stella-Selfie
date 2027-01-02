import { createHash, randomUUID } from "node:crypto";
import { InputError } from "./errors";
import { validText } from "./plugin";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
export type CameraContext = {
  agentId?: string; workspaceDir?: string; sessionKey?: string; sessionId?: string; runId?: string;
  senderIsOwner?: boolean; requesterSenderId?: string; agentAccountId?: string; messageChannel?: string;
  inputProvenance?: {
    kind: string; jobId?: string; sourceTool?: string; sourceRole?: string; sourceRelation?: string;
    internalPluginId?: string; sourceSessionKey?: string; originSessionId?: string; sourceChannel?: string;
  };
  deliveryContext?: { threadId?: string | number; deliveryIntent?: unknown; channel?: string; accountId?: string; to?: string };
  memoryAudience?: { kind: string; agentId?: string };
  assertMemoryAudienceCurrent?: () => void; assertInvocationCurrent?: () => void; assertInputCommitAllowed?: () => void;
  backgroundRun?: unknown; memoryFlush?: unknown; sandboxed?: boolean;
};

export interface Scene {
  event_id: string; timestamp: string; observed_at: string; timezone: string; activity: string;
  location?: string; appearance?: string; city?: string; city_id?: string; location_props?: string[];
  mirror?: "available" | "unavailable";
}

export type SceneInvocation = {
  agentId: string; sessionKey: string; sessionId: string; runId: string;
  workspace: string; sender: string; channel: string; account: string;
};
export function normalizeWorkspace(dir: string) {
  const real = realpathSync.native(resolve(dir));
  return process.platform === "win32" ? real.toLowerCase() : real;
}

// A forwarded or queued route cannot inherit the sender's private turn.
function sameExternalInput(ctx: Pick<CameraContext, "inputProvenance" | "sessionKey" | "sessionId">, channel?: string) {
  const source = ctx.inputProvenance;
  return !source || (source.kind === "external_user" && !source.jobId && !source.sourceTool && !source.sourceRole &&
    !source.sourceRelation && !source.internalPluginId && (!source.sourceSessionKey || source.sourceSessionKey === ctx.sessionKey) &&
    (!source.originSessionId || source.originSessionId === ctx.sessionId) &&
    (!source.sourceChannel || source.sourceChannel === channel));
}

function matchingDelivery(ctx: CameraContext) {
  const route = ctx.deliveryContext;
  if (!route) return true;
  if (route.threadId != null || route.deliveryIntent || (route.channel && route.channel !== ctx.messageChannel) ||
      (route.accountId && route.accountId !== (ctx.agentAccountId || "default"))) return false;
  if (!route.to || route.to === ctx.requesterSenderId || route.to === ctx.sessionKey) return true;
  return ctx.messageChannel === "webchat" && (route.to === "webchat" ||
    (route.to === "dashboard" && ctx.sessionKey?.startsWith("agent:" + ctx.agentId + ":dashboard:")));
}

export function supportedContext(ctx: CameraContext) {
  const { messageChannel, sessionKey, agentId, memoryAudience } = ctx;
  if (ctx.backgroundRun || ctx.memoryFlush || ctx.sandboxed || ctx.senderIsOwner === false ||
      (messageChannel && messageChannel !== "webchat") || !sameExternalInput(ctx, messageChannel) ||
      !matchingDelivery(ctx)) return false;
  if (memoryAudience && (memoryAudience.kind !== "owner-private" ||
      (agentId && memoryAudience.agentId !== agentId))) return false;
  if (!agentId || !sessionKey) return true;
  const prefix = "agent:" + agentId + ":";
  if (!sessionKey.startsWith(prefix)) return false;
  const route = sessionKey.slice(prefix.length);
  return route === "main" || /^dashboard:[0-9a-f-]+$/i.test(route);
}

export function privateInvocation(ctx: CameraContext, signal?: AbortSignal): SceneInvocation {
  const { agentId, sessionKey, sessionId, runId, workspaceDir, requesterSenderId, messageChannel, memoryAudience } = ctx;
  if (signal?.aborted || !ctx.assertInvocationCurrent || !agentId || !sessionId || !runId ||
      !requesterSenderId || !messageChannel || !workspaceDir || !sessionKey?.startsWith("agent:" + agentId + ":") ||
      ctx.senderIsOwner !== true || !supportedContext(ctx)) throw new Error("Private invocation required");
  ctx.assertInvocationCurrent();
  if (memoryAudience) {
    if (memoryAudience.kind !== "owner-private" || memoryAudience.agentId !== agentId || !ctx.assertMemoryAudienceCurrent) {
      throw new Error("Owner-only audience required");
    }
    ctx.assertMemoryAudienceCurrent();
  }
  return { agentId, sessionKey, sessionId, runId, workspace: normalizeWorkspace(workspaceDir),
    sender: requesterSenderId, channel: messageChannel, account: ctx.agentAccountId ?? "" };
}

export const PUBLISHED_SCENES = Symbol.for("openclaw.ecosystem.published-scenes.v1");

export interface PublishedSceneSource {
  readonly readTool?: string;
  resolvePublished(ref: string, invocation: SceneInvocation): Promise<
    { ok: true; kind: "current" | "history"; scene: Scene } | { ok: false; code: "expired" | "changed" | "unavailable" }
  >;
}


export type Locator = {
  source: string; instance: string; eventId: string; observedAt: string; digest: string;
};

export function fingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function missing(): never {
  throw new InputError("SCENE_MISSING", "无法核实原观察，请在本人私聊中重新读取，不要自动换景。");
}

// Accept only the agreed subset. The reference never conveys permission to
// query the producer, infer a location, or submit this material externally.
function observation(value: Scene): Scene {
  if (!value || !validText(value.event_id, 256) || !validText(value.timestamp, 64) || !Number.isFinite(Date.parse(value.timestamp)) ||
      Date.parse(value.timestamp) > Date.parse(value.observed_at) ||
      !validText(value.observed_at, 64) || !Number.isFinite(Date.parse(value.observed_at)) ||
      !validText(value.timezone, 100) || !validText(value.activity, 1500) ||
      (value.mirror !== undefined && !["available", "unavailable"].includes(value.mirror)) ||
      (value.location_props !== undefined && (!Array.isArray(value.location_props) ||
        value.location_props.length > 12 || value.location_props.some(item => !validText(item, 120)))) ||
      [value.city, value.city_id, value.appearance, value.location].some(x => x !== undefined && !validText(x, 700))) missing();
  const { event_id, timestamp, observed_at, timezone, activity, location, appearance, city, city_id, location_props, mirror } = value;
  return { event_id, timestamp, observed_at, timezone, activity, location, appearance, city, city_id, location_props, mirror };
}

// A registry key can be reused after reload. A WeakMap distinguishes actual
// instances without retaining a retired provider or any of its private data.
const instances = new WeakMap<PublishedSceneSource, string>();

async function readPublished(provider: PublishedSceneSource, ref: string, scope: SceneInvocation, signal?: AbortSignal) {
  signal?.throwIfAborted();
  let stop: () => void;
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<undefined>(resolve => {
    stop = () => resolve(undefined);
    timer = setTimeout(stop, 5_000);
    signal?.addEventListener("abort", stop, { once: true });
  });
  try {
    return await Promise.race([provider.resolvePublished(ref, { ...scope }), deadline]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer!);
    signal?.removeEventListener("abort", stop!);
  }
}

function registry() {
  const table = (globalThis as Record<symbol, unknown>)[PUBLISHED_SCENES];
  return table instanceof Map ? table as Map<string, PublishedSceneSource> : undefined;
}

// A tool name is only a discovery hint. Stella never dispatches another tool.
export function describeObservation(locator: Locator) {
  const { source, instance, eventId, observedAt } = locator;
  const provider = registry()?.get(source);
  const available = !!provider && instances.get(provider) === instance;
  const hint = available ? provider.readTool : undefined;
  const readTool = typeof hint === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(hint) ? hint : undefined;
  return { source, eventId, observedAt, available, ...(readTool && { readTool }) };
}

// Pin the source before any media work. Resolve it once, after all asynchronous preparation.
export function bindObservation(ref: string, kind: "current" | "history") {
  const [id, token, rest] = ref.split(".");
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id) || !token || rest !== undefined) missing();
  const table = registry();
  const provider = table?.get(id);
  if (!table || !provider || typeof provider.resolvePublished !== "function") missing();
  const instance = instances.get(provider) ?? randomUUID();
  instances.set(provider, instance);

  function checkSource() {
    if (registry() !== table || table?.get(id) !== provider) missing();
  }
  return async (scope: SceneInvocation, signal: AbortSignal) => {
    checkSource();
    const result = await readPublished(provider, ref, scope, signal);
    if (!result?.ok || result.kind !== kind) missing();
    const { observed_at, ...facts } = observation(result.scene);
    const locator: Locator = {
      source: id, instance, eventId: facts.event_id, observedAt: observed_at, digest: fingerprint(facts),
    };
    return { locator, mirror: facts.mirror, checkSource };
  };
}
