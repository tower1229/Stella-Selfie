import { cameraParameters, parseRequest } from "./camera-request";
import { generatePrepared, InputError, prepareImageRequest, type PluginIntegration, type StellaHost } from "./plugin";
import { localActionHint } from "./errors";
import { RecentShots, type Phase, type SavedPhoto } from "./recent-shots";
import {
  bindObservation, fingerprint, normalizeWorkspace, privateInvocation, supportedContext, type CameraContext,
} from "./scene-provider-protocol";

export const CAMERA_API_VERSION = 3;
type Config = Record<string, unknown>;
export interface CameraHost extends StellaHost<Config> {
  runtime: StellaHost<Config>["runtime"] & {
    channel: { media: {
      saveMediaBuffer(data: Buffer, mime: string, subdir: string, maxBytes?: number): Promise<{ path: string }>;
    } };
  };
}

const notices: Record<Phase, string> = {
  submitted: "照片正在生成，请勿重复拍摄。",
  unknown: "拍摄请求已发出，结果未知，可能已收费。未自动重拍。",
  unusable: "图片服务已返回，结果未通过校验，可能已收费。未自动重拍。",
  generated_not_delivered: "照片已生成，但未能交付，可能已收费。未自动重拍。",
  saved: "照片已保存，尚未交给原会话。",
  handed_off: "照片已交给宿主，送达情况未核实。",
  delivered: "照片已送达原会话。",
  withdrawn: "本次照片交付已撤回。",
};

type Receipt = NonNullable<ReturnType<RecentShots["get"]>>;
type ToolDetails = {
  ok: boolean; code: string; photo?: Phase; sourceReply?: SavedPhoto | { text: string };
  candidates?: ReturnType<RecentShots["locate"]>["candidates"];
};

function result(details: ToolDetails, text = JSON.stringify(details)) {
  return { content: [{ type: "text" as const, text }], details };
}

function failed(error: unknown) {
  const code = error instanceof InputError ? error.code : "UNAVAILABLE";
  const safe = ["SCENE_MISSING", "SCENE_CHANGED", "MIRROR_UNVERIFIED", "BUSY"];
  const message = error instanceof InputError && safe.includes(code) ? error.message : "拍摄未执行。" + localActionHint(code);
  return result({ ok: false, code }, message);
}

const description = [
  "Take one photo now in the owner's private chat. Use alone as the final tool for a shot. Never use for discussion.",
  "Write the full image prompt yourself in any language, using local reference images for identity. Give a short visual clue.",
  "Use creative for an independent creation. For real scenes read the exact current or past observation this turn.",
  "Verify a requested action actually happened first. Never invent events to satisfy a photo or silently change sources.",
  "previous alone is a free lookup. Choose by context or clarify ambiguity. handed_off is not proof of delivery.",
  "For an observed retake use the original available read tool with the exact event and time, then previous with a fresh history reference.",
  "For a creative retake write a new creative prompt. Never request a receipt, retry generation automatically or fall back to other tools.",
].join(" ");

export function createCamera(api: CameraHost, integration: PluginIntegration<Config>) {
  const records = new RecentShots();
  const shutdown = new AbortController();

  function dispose() {
    shutdown.abort();
    records.clear();
  }

  function workspace(agentId: string) {
    if (shutdown.signal.aborted || !integration.listAgentIds(api.config).includes(agentId)) throw new Error("Unavailable");
    return normalizeWorkspace(api.runtime.agent.resolveAgentWorkspaceDir(api.config, agentId));
  }

  // Hand the saved native media to the original chat once. These WebChat hosts
  // provide no per-attachment confirmation, so a handoff stays unverified.
  function outcome(item: Receipt, check: () => void, code?: string) {
    try { check(); }
    catch { return result({ ok: false, code: "INACTIVE" }); }
    const media = item.saved;
    if (media) records.finish(item, "handed_off");
    const photo = item.phase;
    const text = notices[photo];
    return result({ ok: true, code: code ?? photo, photo, sourceReply: media ?? { text } }, text);
  }

  async function execute(ctx: CameraContext, callId: string, raw: unknown, signal?: AbortSignal) {
    const lifetime = signal ? AbortSignal.any([shutdown.signal, signal]) : shutdown.signal;
    const scope = privateInvocation(ctx, lifetime);
    if (!callId || scope.workspace !== workspace(scope.agentId)) throw new Error("Private chat required");
    const { runId, ...session } = scope;
    const owner = fingerprint(session);
    const key = fingerprint([owner, runId]);
    const check = () => {
      const current = privateInvocation(ctx, lifetime);
      if (fingerprint(current) !== fingerprint(scope) || scope.workspace !== workspace(scope.agentId)) {
        throw new Error("Invocation changed");
      }
    };
    const request = parseRequest(raw);
    if (!("prompt" in request)) return result(records.locate(owner));
    const prior = records.get(key);
    if (prior) return outcome(prior, check);
    if (typeof api.runtime.channel?.media?.saveMediaBuffer !== "function" ||
        typeof api.runtime.imageGeneration?.generate !== "function") {
      throw new InputError("MEDIA_UNAVAILABLE", "Missing native camera capabilities");
    }
    const { source, scene_ref, prompt, aspectRatio, resolution, caption, clue } = request;
    const resolve = source === "creative" ? undefined :
      bindObservation(scene_ref!, source === "current" ? "current" : "history");
    const prepared = await prepareImageRequest(api, integration, {
      schemaVersion: 2, agentId: scope.agentId, prompt, aspectRatio, resolution,
    });
    check();
    if (normalizeWorkspace(prepared.workspace) !== scope.workspace) throw new Error("Workspace changed");
    const observation = resolve ? await resolve(scope, lifetime) : undefined;

    // No asynchronous work between the final observation and native submission.
    if (request.requiresMirror && observation?.mirror !== "available") {
      throw new InputError("MIRROR_UNVERIFIED", "无法核实现场有可用镜面，未发起拍摄。");
    }
    if (source === "previous") records.requirePrevious(owner, observation!.locator);
    check();
    observation?.checkSource();
    const item = records.claim(key, owner, observation?.locator, clue);
    if (!item) return outcome(records.get(key)!, check);
    const generated = await generatePrepared(api, prepared, lifetime);
    if (!generated.ok) {
      records.finish(item, generated.error.generationOutcome === "unknown" ? "unknown" : "unusable");
      return outcome(item, check, generated.error.code);
    }

    try {
      check();
      const { buffer, mimeType } = generated.image;
      const saved = await api.runtime.channel.media.saveMediaBuffer(buffer, mimeType, "outbound", buffer.length);
      if (typeof saved.path !== "string" || !saved.path.trim()) throw new Error("Missing media");
      item.saved = {
        ...(caption && { text: caption }), mediaUrls: [saved.path],
        attachments: [{ type: "image", mediaUrl: saved.path, mimeType, sizeBytes: buffer.length }],
      };
      records.finish(item, "saved");
    } catch {
      records.finish(item, "generated_not_delivered");
    }
    return outcome(item, check);
  }

  function tool(ctx: CameraContext) {
    try {
      if (shutdown.signal.aborted || !supportedContext(ctx)) return null;
      if (ctx.agentId && ctx.workspaceDir && workspace(ctx.agentId) !== normalizeWorkspace(ctx.workspaceDir)) return null;
    } catch { return null; }
    return {
      name: "stella_selfie", label: "Stella Selfie", catalogMode: "direct-only" as const, canDeliverSourceReply: true,
      description, parameters: cameraParameters,
      async execute(callId: string, raw: unknown, signal?: AbortSignal) {
        try { return await execute(ctx, callId, raw, signal); }
        catch (error) { return failed(error); }
      },
    };
  }
  return { tool, dispose };
}
