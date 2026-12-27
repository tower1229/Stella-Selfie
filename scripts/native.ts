import { createSelfieTool, type CameraConfig, type CameraContext, type CameraHost } from "./camera";

interface Config {
  plugins?: { entries?: Record<string, { enabled?: boolean; config?: { selfie?: { enabled?: boolean } } }> };
}
interface PluginApi extends CameraHost<Config> {
  pluginConfig?: CameraConfig & { standalone?: boolean };
  registerTool(factory: (ctx: CameraContext) => ReturnType<typeof createSelfieTool<Config>>, options: { name: string }): void;
}

export default {
  id: "stella-selfie",
  name: "Stella Selfie",
  register(api: PluginApi) {
    const her = api.config.plugins?.entries?.["stella-timeline-plugin"];
    if (api.pluginConfig?.standalone === false || (her?.enabled !== false && her?.config?.selfie?.enabled === true)) return;
    const { listAgentIds } = require("openclaw/plugin-sdk/agent-scope-runtime") as {
      listAgentIds(cfg: Config): readonly string[];
    };
    api.registerTool(ctx => createSelfieTool(api, ctx, listAgentIds, api.pluginConfig ?? {}), { name: "stella_selfie" });
  },
};
