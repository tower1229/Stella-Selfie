import * as path from "node:path";
import * as fs from "node:fs";
import { cameraParameters, composeValidatedRequest, parseRequest, type SceneReader } from "./camera-composition";
import { InputError, prepareCamera, type CameraConfig, type StellaHost } from "./plugin";
import { localActionHint } from "./errors";
import type { SceneReference } from "./scene-provider-protocol";
import { readPersonaVisualStyle } from "./persona-style";

export const CAMERA_API_VERSION = 1;
export { type CameraConfig, type SceneReader, InputError };

export interface CameraContext {
  agentId?: string;
  workspaceDir?: string;
  sessionKey?: string;
  sessionId?: string;
  runId?: string;
  senderIsOwner?: boolean;
  messageChannel?: string;
  inputProvenance?: { kind: string };
  memoryAudience?: { kind: string; agentId?: string };
  assertMemoryAudienceCurrent?: () => void;
  assertInvocationCurrent?: () => void;
  sandboxed?: boolean;
  backgroundRun?: unknown;
  memoryFlush?: unknown;
}

export interface CameraHost<C> extends StellaHost<C> {
  runtime: StellaHost<C>["runtime"] & {
    channel: { media: {
      saveMediaBuffer(data: Buffer, mime: string, subdir: string, maxBytes?: number): Promise<{ path: string }>;
    } };
  };
}

function failure(code: string, stage: string, text: string) {
  return {
    content: [{ type: "text" as const, text }],
    details: { ok: false, code, stage, sourceReply: { text } },
  };
}

function boundOwner(ctx: CameraContext, ids: readonly string[]) {
  const key = ctx.sessionKey;
  const id = ctx.agentId;
  if (!key || !id || !ids.includes(id) || !key.startsWith("agent:" + id + ":") ||
      ctx.sandboxed || ctx.backgroundRun || ctx.memoryFlush || ctx.senderIsOwner === false ||
      /:(?:group|channel|cron|subagent|automation):/i.test(key) ||
      (ctx.inputProvenance && ctx.inputProvenance.kind !== "external_user")) return false;
  if (ctx.memoryAudience) {
    if (ctx.memoryAudience.kind !== "owner-private" || ctx.memoryAudience.agentId !== id || !ctx.assertMemoryAudienceCurrent) return false;
    ctx.assertMemoryAudienceCurrent();
    return true;
  }
  return ctx.senderIsOwner === true && ctx.messageChannel === "webchat";
}

/** The native tool supplies a session-bound scene adapter when Her is present. */
export function createSelfieTool<C>(
  api: CameraHost<C>, ctx: CameraContext, listAgentIds: (config: C) => readonly string[],
  camera: CameraConfig, read?: SceneReader, remember?: (reference?: SceneReference) => void,
) {
  return {
    name: "stella_selfie",
    label: "Stella Selfie",
    catalogMode: "direct-only" as const,
    canDeliverSourceReply: true,
    description: [
      "Take and send ONE photo of yourself with your authorized avatar, only on a private user request. No exec or image_generate. Use this alone as the FINAL tool step. Do not send the image again or repeat the caption.",
      ...(read ? ["For a first or current selfie, call this tool directly even on an empty timeline. Her can establish the scene after camera checks. Never invent a setting or call timeline_resolve to fill the gap."] : []),
      read
        ? "Linked timeline mode: for a new action finish a successful timeline_transition first (e.g. try_on before a mirror shot, leave_shop before a street shot) and never take a substitute after a failure. Use mode=mirror at a fitting mirror, direct for an ordinary selfie, third_person only if requested, composition=closer for a detail. Current shots need only the lens and framing. For a closer view of the last photo use intent=previous and the same lens. If unavailable ask which moment they mean. For an earlier scene use intent=history and historyQuery in the conversation language (this makes a new image of a past scene, do not claim it retrieves a saved photo). For imagination use intent=creative, city and setting without a transition."
        : "Standalone mode has no access to current events. Supply an explicitly requested setting for an independent photo.",
      "Creative photos support only the listed settings, an optional city and framing. If the requested setting or costume cannot be represented, explain the limit and ask before shooting. Never substitute another setting.",
    ].join(" "),
    parameters: cameraParameters,
    async execute(toolCallId: string, params: unknown, signal?: AbortSignal) {
      let stage = "permission";
      try {
        const agentId = ctx.agentId;
        const ids = listAgentIds(api.config);
        if (!agentId || !boundOwner(ctx, ids) || !ctx.workspaceDir) {
          return failure("NOT_AUTHORIZED", stage, "请在已授权的本人私聊中请求拍照。");
        }
        const workspace = fs.realpathSync(api.runtime.agent.resolveAgentWorkspaceDir(api.config, agentId));
        if (workspace !== fs.realpathSync(path.resolve(ctx.workspaceDir))) {
          return failure("WORKSPACE_MISMATCH", stage, "当前会话与角色工作区不匹配。");
        }
        ctx.assertInvocationCurrent?.();
        signal?.throwIfAborted();
        stage = "validate";
        const options = parseRequest(params, !!read);
        const prepared = prepareCamera(api, { listAgentIds, camera }, {
          agentId, aspectRatio: options.aspectRatio, resolution: options.resolution,
        }, () => { stage = "reference"; });
        if (prepared.workspace !== workspace) return failure("WORKSPACE_MISMATCH", stage, "角色工作区已变化。");
        stage = "scene";
        const shot = await composeValidatedRequest(options, read, readPersonaVisualStyle(workspace).aesthetic_bias, {
          signal,
          toolCallId,
          runId: ctx.runId,
          agentId,
          sessionKey: ctx.sessionKey!,
          workspaceDir: workspace,
        });
        signal?.throwIfAborted();
        ctx.assertInvocationCurrent?.();
        ctx.assertMemoryAudienceCurrent?.();
        stage = "generate";
        const result = await prepared.generate(shot.image);
        if (!result.ok) {
          const { code, stage: failedAt, actionHint } = result.error;
          const text = failedAt === "generate" ? "图片生成未能完成，未自动重拍。" : "拍照准备失败。";
          return failure(code, failedAt, text + (actionHint ?? ""));
        }
        stage = "save";
        ctx.assertInvocationCurrent?.();
        ctx.assertMemoryAudienceCurrent?.();
        signal?.throwIfAborted();
        const { buffer, mimeType } = result.image;
        const saved = await api.runtime.channel.media.saveMediaBuffer(buffer, mimeType, "outbound", buffer.length);
        if (!saved.path) throw new Error("No saved image");
        stage = "delivery";
        signal?.throwIfAborted();
        ctx.assertInvocationCurrent?.();
        ctx.assertMemoryAudienceCurrent?.();
        remember?.(shot.eventId && shot.observedAt ? { eventId: shot.eventId, observedAt: shot.observedAt } : undefined);
        const sourceReply = {
          ...(shot.caption && { text: shot.caption }),
          mediaUrls: [saved.path],
          attachments: [{ type: "image" as const, mediaUrl: saved.path, mimeType, sizeBytes: buffer.length }],
        };
        return {
          content: [{ type: "text" as const, text: "Image prepared for the current conversation." }],
          details: { ok: true, mode: shot.mode, intent: shot.intent, eventId: shot.eventId, sourceReply },
        };
      } catch (error) {
        if (error instanceof InputError) {
          const text = stage === "reference" || stage === "validate"
            ? "拍照准备失败。" + localActionHint(error.code) : error.message;
          return failure(error.code, stage, text);
        }
        if (stage === "save") return failure("SAVE_FAILED", stage, "照片已生成，但保存失败，未自动重拍。");
        return failure("PHOTO_FAILED", stage, "拍照未完成，未自动重拍。");
      }
    },
  };
}
