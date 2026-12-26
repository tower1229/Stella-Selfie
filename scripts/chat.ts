import {
  InputError,
  prepareImageRequest,
  type ImagePreparationHost,
  type ImageProvider,
  type ImageRequest,
} from "./plugin";
import { createReferenceSnapshot } from "./reference-snapshots";
import { MissingConfigPathError, readAgentLocations, runOpenClawJson, type AgentLocation } from "./native-cli";

export { releaseReferences } from "./reference-snapshots";

export interface ChatRequest extends ImageRequest {
  agentId: string;
  caption?: string;
}

export interface ChatState {
  agents: AgentLocation[];
  skills: unknown;
  providers: ImageProvider[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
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
  const { caption, ...imageRequest } = request;
  // Older development builds attached scene data to a complete prompt. Discard
  // only these hints, even if malformed. All other unknown keys still fail validation.
  for (const hint of ["mode", "sparse", "sceneKind", "timeline", "timelineActiveScene", "skipPersonaOverlay"]) {
    Reflect.deleteProperty(imageRequest, hint);
  }
  const prepared = prepareImageRequest(
    host(state),
    { listAgentIds: () => state.agents.map((a) => a.id), onWarning: (m) => console.error(m) },
    imageRequest,
  );

  const { modelOverride, prompt, count, resolution, aspectRatio, inputImages } = prepared.params;
  const { referenceToken, images } = createReferenceSnapshot(prepared.workspace, prepared.agentId, inputImages);
  return {
    schemaVersion: 1,
    ok: true,
    agentId: prepared.agentId,
    referenceToken,
    toolInput: {
      model: modelOverride, prompt, count, images,
      ...(resolution !== undefined ? { resolution } : {}),
      ...(aspectRatio ? { aspectRatio } : {}),
    },
    ...(caption !== undefined ? { caption } : {}),
  };
}
