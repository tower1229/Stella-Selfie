import { createSelfieTool, InputError, type CameraConfig, type CameraContext, type CameraHost, type SceneReader } from "./camera";
import { findSceneProvider, normalizeWorkspaceScope, type SceneReference } from "./scene-provider-protocol";

interface PluginApi extends CameraHost<Record<string, unknown>> {
  pluginConfig?: CameraConfig;
  registerTool(
    factory: (ctx: CameraContext) => ReturnType<typeof createSelfieTool<Record<string, unknown>>>,
    options: { name: string },
  ): void;
}

export function registerStellaSelfiePlugin(
  api: PluginApi,
  deps?: { listAgentIds?: (cfg: Record<string, unknown>) => readonly string[] },
) {
  const listAgentIds = deps?.listAgentIds ?? (
    require("openclaw/plugin-sdk/agent-scope-runtime") as {
      listAgentIds(cfg: Record<string, unknown>): readonly string[];
    }
  ).listAgentIds;
  // Retain only the reference for the last successful source reply. A failed
  // shot cannot displace it, and a creative shot has no timeline reference.
  const frames = new Map<string, SceneReference>();
  api.registerTool((ctx) => {
    let workspaceDir = ctx.workspaceDir;
    if (!workspaceDir && ctx.agentId) {
      try {
        workspaceDir = api.runtime.agent.resolveAgentWorkspaceDir(api.config, ctx.agentId);
      } catch {
        workspaceDir = undefined;
      }
    }
    const provider = ctx.agentId && workspaceDir ? findSceneProvider(workspaceDir, ctx.agentId) : undefined;
    const scope = JSON.stringify([ctx.agentId, workspaceDir && normalizeWorkspaceScope(workspaceDir), ctx.sessionKey, ctx.sessionId]);
    const remember = (reference?: SceneReference) => {
      frames.delete(scope);
      if (reference) frames.set(scope, reference);
      if (frames.size > 256) frames.delete(frames.keys().next().value!);
    };
    const read: SceneReader | undefined = provider
      ? async (lookup, meta) => {
          const invocation = {
            toolCallId: meta?.toolCallId ?? "",
            runId: meta?.runId ?? ctx.runId,
            agentId: meta?.agentId ?? ctx.agentId ?? "",
            sessionKey: meta?.sessionKey ?? ctx.sessionKey ?? "",
            workspaceDir: meta?.workspaceDir ?? workspaceDir ?? "",
          };
          const resolve = () => {
            if (lookup.previous) {
              const reference = frames.get(scope);
              if (!reference || provider.version !== 2 || !provider.revisitScene) {
                throw new InputError("SCENE_MISSING", "无法确认上一张照片，请说明想重拍哪个场景。");
              }
              return provider.revisitScene({ ...invocation, reference });
            }
            return provider.version === 2 && lookup.mode === "read_only_fast"
              ? provider.observeCurrent({ ...invocation, signal: meta?.signal })
              : provider.readScene({ ...invocation, lookup });
          };
          const response = await resolve();
          if (!response.ok) {
            throw new InputError(response.code, response.message);
          }
          return { resolved: response.resolved, expectedEventId: response.expectedEventId };
        }
      : undefined;
    return createSelfieTool(api, ctx, listAgentIds, api.pluginConfig ?? {}, read, remember);
  }, { name: "stella_selfie" });
}

export default {
  id: "stella-selfie",
  name: "Stella Selfie",
  register(api: PluginApi) {
    registerStellaSelfiePlugin(api);
  },
};
