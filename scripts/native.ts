import { createCamera, type CameraHost } from "./camera";
import type { CameraConfig } from "./plugin";

interface PluginApi extends CameraHost {
  pluginConfig?: CameraConfig;
  registerTool(factory: { contextVersion: 2; create: ReturnType<typeof createCamera>["tool"] }, options: { name: string }): void;
  lifecycle?: { registerRuntimeLifecycle?(entry: { id: string; dispose(): void }): void };
  on?(name: "gateway_stop", handler: () => void): void;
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
  const camera = createCamera(api, { listAgentIds, camera: api.pluginConfig });
  api.registerTool({ contextVersion: 2, create: camera.tool }, { name: "stella_selfie" });
  api.lifecycle?.registerRuntimeLifecycle?.({ id: "stella-camera", dispose: camera.dispose });
  api.on?.("gateway_stop", camera.dispose);
}

export default {
  id: "stella-selfie",
  name: "Stella Selfie",
  register(api: PluginApi) { registerStellaSelfiePlugin(api); },
};
