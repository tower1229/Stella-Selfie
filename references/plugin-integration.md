# OpenClaw Native Plugin & In-Process Integration

## Plugin ownership (`stella_selfie`)

`stella-selfie` is the sole owner of the `stella_selfie` tool and its configuration under `plugins.entries.stella-selfie.config`.

| Setting | Default | Notes |
| --- | --- | --- |
| `model` | `agents.defaults.mediaModels.image.primary` | Must be a host-declared `provider/model` supporting reference-image editing. |
| `AvatarBlendEnabled` | `true` | Blend optional images from `AvatarsDir`. |
| `AvatarMaxRefs` | `1` | Total references including required `Avatar` (capped at `16` or model `maxInputImages`). |
| `AvatarAllowedRoots` | workspace `assets/` and `avatars/` | Non-empty absolute directories replacing defaults. |

Legacy `skills.entries.stella-selfie.config`, `Provider`, and environment variable overrides are ignored.

## Automatic linkage with Her

Stella discovers a matching provider in the same process by agent ID and real workspace path. No cross-plugin settings are needed. Her registers `SceneProvider v2` and the read-only `SceneProvider v1` under separate global symbols, `openclaw.ecosystem.scene-provider.v2` and `openclaw.ecosystem.scene-provider.v1`. The tool factory prefers v2 in either load order.

1. The host binds a single-use ticket in `before_tool_call`. It expires after 30 seconds. Stella verifies owner access, workspace, requested geometry, model and avatar bytes before consuming that ticket. Requests carry `toolCallId`, `runId`, `agentId`, `sessionKey` and `workspaceDir`.
2. For a current shot, call `observeCurrent` once. Her alone can fill a gap on a verified private request. A committed transition takes precedence. Failed transitions, stale IDs and failed observations stop capture. There is no retry through v1 or creative mode. A v1-only host uses `readScene` with `read_only_fast`.
3. Use `readScene` with `read_only` for history. The optional v2 method `revisitScene` takes the event ID and observation time saved by Stella for the last prepared photo in this session. It cannot restore an expired event or cross a persona rebuild.
4. Creative shots require an explicit `setting`. Without a matching provider, only creative mode is available. For linked shots, the provider returns camera-facing fields. Stella uses the event's actual outfit and Her's light at observation time.

The native tool returns one `details.sourceReply` to OpenClaw. This marks a prepared reply. Confirmation of delivery belongs to the host.

## Lower-level in-process adapter (`generateForPlugin`)

Same-host plugins that only need one in-memory edited image buffer (no chat delivery) can call `generateForPlugin` from `dist/scripts/plugin.js`:

```ts
import { createRequire } from "node:module";
import path from "node:path";
import { listAgentIds } from "openclaw/plugin-sdk/agent-scope-runtime";

const require = createRequire(import.meta.url);
const { generateForPlugin } = require(path.join(stellaPluginDir, "dist/scripts/plugin.js"));

const result = await generateForPlugin(
  api,
  { listAgentIds, onWarning: (message) => api.logger.warn(message) },
  {
    schemaVersion: 1,
    agentId: callerConfig.agentId ?? "main",
    prompt: "A first-person front-camera POV selfie of this person taken at arm's length.",
    // geography: { source: "explicit", city: "FR/Paris" },
    // resolution: "2K",
    // aspectRatio: "3:4",
  },
);
```

Configuration for `generateForPlugin` is read from `integration.camera` or `plugins.entries.stella-selfie.config`, defaulting `model` to `agents.defaults.mediaModels.image.primary`. Reference EXIF/GPS location metadata is stripped in memory on every call.

## Reference rules

- `Avatar` is required in the bound Agent's `IDENTITY.md`.
- `AvatarsDir` is optional.
- Only local JPEG, PNG, or WebP files inside authorized roots (max 20 MiB each) are accepted.
- Duplicate `Avatar` or `AvatarsDir` declarations fail with `IDENTITY_UNREADABLE`.

Official references: [Plugin runtime media helpers](https://docs.openclaw.ai/plugins/sdk-runtime/media#api-runtime-imagegeneration), [Agent workspace](https://docs.openclaw.ai/concepts/agent-workspace).
