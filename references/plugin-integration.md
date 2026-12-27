# In-process integration for same-host plugins

## Chat tool

The npm tarball exposes `stella_selfie`. The active entry owns `model`, `AvatarMaxRefs`, `AvatarBlendEnabled` and `AvatarAllowedRoots`:

| Active entry | Settings | Scene source |
| --- | --- | --- |
| Her with `selfie.enabled=true` | `plugins.entries.stella-timeline-plugin.config.selfie` | Her timeline in the same agent and session |
| Standalone Stella | `plugins.entries.stella-selfie.config` | Explicit setting supplied for this request |

When no model is specified, the tool follows `agents.defaults.mediaModels.image.primary`. It defaults to one local reference and ignores Skill environment settings. Additional approved reference locations should be narrow absolute directories. A host model must support the selected image count, editing, aspect ratio and resolution. A failure returns its stage without another generation attempt.

In a private conversation, the request `{"mode":"mirror"}` gets the current scene once and checks for a mirror. For a closer view, add `"composition":"closer"`. To revisit an earlier fitting use `{"mode":"mirror","intent":"history","historyQuery":"试穿橘色风衣"}`. A missing or ambiguous record needs clarification. An independent request like `{"intent":"creative","setting":"街边","city":"京都"}` uses the verified city and skips the timeline. A caption belongs only to the delivered message.

The native entry uses the host's outbound media store and a source reply. The lower-level adapter below returns bytes to its caller.

This entry is for an OpenClaw plugin on the same host. It returns one image in memory, without a Stella material copy or chat delivery. Preview, persistence, uploading and publishing belong to the calling plugin. Do not serialize image buffers into model tool results or logs.

## Calling the adapter

The installed Stella skill ships `dist/scripts/plugin.js` and its supporting modules. Resolve the skill directory from explicit configuration in the calling plugin, never from the Agent workspace or process cwd. Load the CommonJS module from an ESM plugin with `createRequire`:

```ts
import { createRequire } from "node:module";
import path from "node:path";
import { listAgentIds } from "openclaw/plugin-sdk/agent-scope-runtime";

const require = createRequire(import.meta.url);
const { generateForPlugin } = require(path.join(stellaSkillDir, "dist/scripts/plugin.js"));

const result = await generateForPlugin(
  api, // The calling plugin's OpenClawPluginApi; pass the active host config/runtime.
  { listAgentIds, onWarning: message => api.logger.warn(message) },
  {
    schemaVersion: 1,
    agentId: callerConfig.agentId ?? "main",
    prompt: "A first-person front-camera POV selfie of this person taken at arm's length, seated by a cafe window, close-up to chest-up framing, looking directly into the lens, no phone or selfie-taking hand visible in frame.",
    // geography: { source: "explicit", city: "FR/Paris" }, // When the user requested Paris, France.
    // resolution: "2K", // Include only when explicitly requested; helper applies 2K when supported.
    // aspectRatio: "3:4", // Include only when explicitly requested.
  },
);

if (!result.ok) {
  // Return this safe error to the calling workflow; no automatic generation retry.
  return { ok: false, error: result.error };
}

// Keep these bytes inside the calling workflow, not in a model-facing tool response.
const { buffer, mimeType } = result.image;
// Feed buffer/mimeType into the caller's own preview, storage or publishing flow.
```

The adapter calls `api.runtime.imageGeneration.generate(...)` with `cfg`, the bound Agent's `agentDir`, exact `modelOverride`, `autoProviderFallback: false`, one output and validated reference buffers. `api.runtime.agent` resolves the actual workspace and authentication directory. `listAgentIds` validates the binding before those resolvers run; unknown bindings fail instead of falling back.

## Request and result

Use `schemaVersion: 1`, a complete `prompt` and optional `agentId`, `resolution` (1K/2K/4K), `aspectRatio` and `geography`. The resolution defaults to 2K only when supported. The default Agent is the exact ID `main`. No count, target, caption, channel, saveDir, description or per-request credential fields are accepted. The caller composes and crops the image following SKILL.md. The adapter never loads a profile or timeline. Requests without geography retain their exact prompt.

For a visible city, move every city reference into a single structured `geography`. Use a required string `city`, optionally qualified as `CC/area/city`, plus `source` of `explicit` for the user's city, `timeline` for an event or `persona` for a confirmed home scene. Optional `id`, `country`, `area` and `timezone` must agree with the [offline catalog](../assets/cities.md). No caller-provided label, coordinates or verification flag is trusted. Set `visible: false` to validate a city for a closed interior without inserting it.

Only the catalog label is appended to a city-free prompt. Unverified automatic geography is omitted. For `CITY_UNVERIFIED`, ask the user which city they meant before calling again. For `CITY_IN_PROMPT`, remove the inline name and any dependent landmarks. Free text is never treated as a reliable geocoder. Neither failure reaches native generation. See [read-only scene selection](timeline-integration.md) for event continuity.

Success is an in-process object:

```ts
{
  schemaVersion: 1,
  ok: true,
  agentId: "main",
  generatedAt: "<UTC ISO timestamp observed after generation>",
  image: { buffer: Buffer, mimeType: "image/jpeg" }
}
```

There is no durable material ID, file path or content description. The adapter does not create a material database or file. `generatedAt` is an observed completion time, not a claimed provider timestamp. Preserve the result inside the calling plugin if later steps need the same image; repeated requests generate a new image.

Failure is `{ schemaVersion: 1, ok: false, error: { code, stage, message, actionHint?, generationOutcome } }`. `stage` is validate/reference/generate. An error before dispatch has outcome not_started; rejected native output has succeeded; exceptions during generation conservatively have unknown. A timeout does not prove that the upstream operation was cancelled or unbilled. No underlying response, credential or stack is exposed in this object.

The caller must await the result. Coordinate workflow timeouts with the host image-generation timeout. Stella adds no retry, fallback, task ID or polling API. The host/provider can have its own internal request policy.

## Shared settings and reference rules

Read settings from `skills.entries.stella-selfie.config`:

```json
{
  "model": "google/gemini-3-pro-image",
  "AvatarBlendEnabled": true,
  "AvatarMaxRefs": 3
}
```

`AvatarAllowedRoots`, when supplied, is a non-empty array of absolute directories replacing the default authorized roots. Defaults authorize only assets and avatars inside the actual Agent workspace; outward symlink/junction targets are not implicitly authorized. The existing AvatarBlendEnabled/AvatarMaxRefs/AvatarAllowedRoots environment settings remain readable, with config taking precedence, followed by process env and skill env.

`Avatar` is required in the bound Agent’s `IDENTITY.md`. `AvatarsDir` is optional. Duplicate declarations of either field fail with `IDENTITY_UNREADABLE`, including blank placeholders. Each image must be a local, authorized JPEG, PNG or WebP file up to 20 MiB. An absent or invalid primary avatar returns `NO_VALID_REFERENCE` before generation even if extras are available. The adapter reads the identity file and original images without modifying them. Blend disabled means main only. References are realpath-deduplicated, extra images are selected newest first, default at most three. Set `AvatarMaxRefs` to 1 for single-reference models. The limit is the smaller of 16 and the model's `maxInputImages` (5 when unspecified). Revalidation produces buffers so a later path change cannot replace the bytes passed to the runtime. No disk snapshot is needed for this in-process interface.

This direct-buffer path differs from ordinary chat: the native image tool may resize or re-encode local reference snapshots before upload. The in-process plugin path does not invoke that chat-tool optimization. Neither path changes the caller's original reference files.

Select a host-declared native model that supports reference-image editing and the requested parameters. Default is `google/gemini-3-pro-image`. The native provider owns auth and output size limits. Credentials are not read from the identity file or passed through request fields. Do not assume a legacy skill-only API key has already configured the host's native provider authentication.

## Verification scope

The adapter has local tests for Agent/auth binding, configuration precedence, reference authorization, single-output validation, parameter forwarding, no file creation and no retry. Real CLI and chat generations have separately exercised this host's native Google provider; other providers are covered by inventory mocks. A calling plugin's own preview/upload flow is outside this repository and still needs consumer-side validation.

Official interfaces: [Plugin runtime media helpers](https://docs.openclaw.ai/plugins/sdk-runtime/media#api-runtime-imagegeneration), [Agent workspace](https://docs.openclaw.ai/concepts/agent-workspace).
