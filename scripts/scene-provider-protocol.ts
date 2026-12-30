import * as fs from "node:fs";
import * as path from "node:path";

export const SCENE_PROVIDER_SYMBOL = Symbol.for("openclaw.ecosystem.scene-provider.v1");

export interface SceneLookup {
  query: string;
  mode: "read_only_fast" | "read_only";
}

export interface SceneReadRequest {
  toolCallId: string;
  runId?: string;
  agentId: string;
  sessionKey: string;
  workspaceDir: string;
  lookup: SceneLookup;
}

export type SceneReadResponse =
  | { ok: true; resolved: unknown; expectedEventId?: string }
  | { ok: false; code: string; message: string };

export interface SceneProviderV1 {
  readonly version: 1;
  readonly pluginId: string;
  matchesScope(workspaceRealPath: string, agentId: string): boolean;
  readScene(request: SceneReadRequest): Promise<SceneReadResponse>;
}

export function normalizeWorkspaceScope(dir: string): string {
  let resolved: string;
  try {
    resolved = fs.realpathSync.native(dir);
  } catch {
    resolved = path.resolve(dir);
  }
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function getRegistry(): Map<symbol, SceneProviderV1> {
  const holder = globalThis as Record<PropertyKey, unknown>;
  const existing = holder[SCENE_PROVIDER_SYMBOL];
  if (existing instanceof Map) {
    return existing as Map<symbol, SceneProviderV1>;
  }
  const created = new Map<symbol, SceneProviderV1>();
  holder[SCENE_PROVIDER_SYMBOL] = created;
  return created;
}

export function registerSceneProvider(provider: SceneProviderV1): () => void {
  const registry = getRegistry();
  const token = Symbol(provider.pluginId);
  registry.set(token, provider);
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    registry.delete(token);
  };
}

export function findSceneProvider(workspaceDir: string, agentId: string): SceneProviderV1 | undefined {
  if (!workspaceDir || !agentId) return undefined;
  const registry = getRegistry();
  if (registry.size === 0) return undefined;
  const normalized = normalizeWorkspaceScope(workspaceDir);
  const providers = [...registry.values()];
  for (let i = providers.length - 1; i >= 0; i -= 1) {
    const provider = providers[i];
    if (provider?.version === 1 && provider.matchesScope(normalized, agentId)) {
      return provider;
    }
  }
  return undefined;
}
