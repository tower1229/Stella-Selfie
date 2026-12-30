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

## Automatic linkage via `SceneProvider v1`

When `stella-timeline-plugin` (Her) is installed on the same OpenClaw host for the same agent workspace, Her registers a scoped read-only `SceneProvider v1` under `Symbol.for("openclaw.ecosystem.scene-provider.v1")`.

- **No cross-plugin switches**: `stella-selfie` has no `standalone` flag and does not read Her's config.
- **Load-order independent**: Each tool factory invocation discovers the matching provider for `(workspaceDir, agentId)`.
- **Fail-closed authorization**: `stella_selfie` forwards `toolCallId`, `runId`, `agentId`, `sessionKey`, and `workspaceDir` to `provider.readScene(...)`. Her validates and consumes a single-use `before_tool_call` ticket issued for that exact invocation.
- **Graceful standalone fallback**: When no matching provider is registered, `stella_selfie` runs in standalone `creative` mode and asks for an explicit `setting`.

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
