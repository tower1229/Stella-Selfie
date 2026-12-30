import { createSelfieTool, InputError, type CameraConfig, type CameraContext, type CameraHost, type SceneReader } from "./camera";
import { findSceneProvider } from "./scene-provider-protocol";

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
    const read: SceneReader | undefined = provider
      ? async (lookup, meta) => {
          const response = await provider.readScene({
            toolCallId: meta?.toolCallId ?? "",
            runId: meta?.runId ?? ctx.runId,
            agentId: meta?.agentId ?? ctx.agentId ?? "",
            sessionKey: meta?.sessionKey ?? ctx.sessionKey ?? "",
            workspaceDir: meta?.workspaceDir ?? workspaceDir ?? "",
            lookup,
          });
          if (!response.ok) {
            throw new InputError(response.code, response.message);
          }
          return { resolved: response.resolved, expectedEventId: response.expectedEventId };
        }
      : undefined;
    return createSelfieTool(api, ctx, listAgentIds, api.pluginConfig ?? {}, read);
  }, { name: "stella_selfie" });
}

export default {
  id: "stella-selfie",
  name: "Stella Selfie",
  register(api: PluginApi) {
    registerStellaSelfiePlugin(api);
  },
};
