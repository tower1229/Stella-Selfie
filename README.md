# Stella Selfie — [简体中文](README_CN.md)

Help OpenClaw generate **persona-consistent** photos of the assistant — the same face, the same character, not a random new person each time.

Three modes, multiple local references, OpenClaw native image generation. Default model is Gemini Pro; any host-configured native model that can edit reference images is allowed. Say “send a selfie” and get one photo in the current conversation. A same-host plugin gets one image Buffer and owns preview, storage and publishing.

|                   Direct selfie                  |                   Mirror selfie                  |                 Third-person photo                |
| :--------------------------------------------: | :--------------------------------------------: | :--------------------------------------------: |
| ![Direct Selfie](./assets/Direct%20Selfie.jpg) | ![Mirror Selfie](./assets/Mirror%20Selfie.jpg) | ![Third-Person Photo](./assets/Third-Person%20Photo.jpg) |

The legacy Skill defaults to `google/gemini-3-pro-image`, 2K when the model supports it, one image, no aspect ratio. Stella does not keep a generated-image backup, even when an extra copy is explicitly requested.

[3.0 migration](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT-0](LICENSE)

## Native photo tool

For an OpenClaw private chat, build the native plugin from a trusted checkout. The WebChat flow on OpenClaw 2026.12.21 uses `stella_selfie`. It returns one image in the current conversation through the host media store. No shell approval or separate send is required.

```sh
npm ci
npm run build
npm pack --offline --ignore-scripts
openclaw plugins install ./stella-selfie-3.0.0.tgz --accept-capabilities
```

Review capabilities before accepting. Configure the agent's local `Avatar` in `IDENTITY.md` under the workspace's `assets` or `avatars` directory. Select an authenticated image editor with `agents.defaults.mediaModels.image.primary`. A request sends the selected reference image and visual description to that provider and may incur a charge.

- **Standalone** — Ask for a setting, for example “Take a selfie in a park.” The plugin cannot read a current scene without Her.
- **With Her** — Enable `plugins.entries.stella-timeline-plugin.config.selfie.enabled`. Her registers the only photo tool and reads its own scene. Set `plugins.entries.stella-selfie.config.standalone` to `false` to keep the independent entry off. A real change of clothes or location goes through `timeline_transition` before capture.
- **Access** — For a restricted tool profile, append `stella_selfie` and the required timeline tools to the target agent's `tools.alsoAllow`. Preserve existing restrictions. Disable the legacy Skill with `skills.entries.stella-selfie.enabled=false`. Restart the gateway after installation.

See the [native contract](references/plugin-integration.md) for configuration ownership and shot examples. The Skill installation and script instructions below cover the legacy path only.

## Installation

**Required setup for each Agent.** Supply a local avatar and set `Avatar` in the Agent’s `IDENTITY.md` before first use. Stella checks it before every generation and never creates or edits the file or your avatar.

```bash
clawhub install stella-selfie
```

> Or download the package from [ClawHub](https://clawhub.ai/skills/stella-selfie) and install it manually.

Verified with OpenClaw 2026.10.9. Use a compatible host that exposes `image_generate`, provider inventory and Agent resolvers, plus a host-supported Node version (baseline `>=24.22.1 <25` or `>=26.12.1`). The runtime has no npm dependencies. Configure the selected Agent's host-native image provider/auth through OpenClaw; old skill-only keys are not migrated automatically.

Install in the intended host, profile, and workspace scope. The turn that starts generation needs `image_generate`, file writing for the request JSON, process execution for reference preparation/cleanup, and access to the actual Agent workspace.

> **Windows PowerShell**: prefix a full Node executable path with `&`, and delete request files with `Remove-Item -LiteralPath`. Finish preparation/cleanup processes before advancing; a process-completion notice is not an image-completion event.

## Configuration

### 1. OpenClaw `openclaw.json`

Put non-sensitive values under `skills.entries.stella-selfie.config`:

```json
{
  "model": "google/gemini-3-pro-image",
  "AvatarBlendEnabled": true,
  "AvatarMaxRefs": 3
}
```

| Option | Default | Description |
| --- | --- | --- |
| `model` | `google/gemini-3-pro-image` | A host-declared native image model that supports reference-image editing |
| `AvatarBlendEnabled` | `true` | Blend extra references from `AvatarsDir`. `false` uses only the main `Avatar` |
| `AvatarMaxRefs` | `3` | Includes the primary image. Set to `1` for single-reference models. Maximum `16` or the model's lower `maxInputImages` limit (`5` if unspecified) |
| `AvatarAllowedRoots` | workspace `assets/` and `avatars/` | Nonempty absolute-directory array that **replaces** the defaults |

`AvatarBlendEnabled` / `AvatarMaxRefs` / `AvatarAllowedRoots` still accept legacy env values. Precedence: config → process env → skill env → defaults. Symlinks/junctions that point outside the workspace do not authorize their targets.

### 2. IDENTITY.md

Place your primary image at `assets/avatar-main.png` in the Agent workspace, or use another authorized path. Keep exactly one `Avatar` line and at most one `AvatarsDir` line in `IDENTITY.md`. Fill in any existing placeholders. Duplicate declarations stop generation. Separate inline comments from the path with a space before `#`.

```markdown
Avatar: ./assets/avatar-main.png
```

- `Avatar` is required. If you previously configured only `AvatarsDir`, select one of those photos as the primary avatar, for example `Avatar: ./avatars/main.jpg`.
- `AvatarsDir` is optional. Add `AvatarsDir: ./avatars` to include extra photos of the same person. A missing or invalid primary avatar stops generation even when extra photos are available.
- `AvatarsURLs` is ignored. Only authorized local images are supported.

### 3. Image requirements

These rules apply to the primary avatar and any additional references.

- JPEG / PNG / WebP, valid signatures, at most 20 MiB each
- Same character, stable key traits
- Variety in style, scene, outfit and expression improves consistency
- Main Avatar first, realpath-deduplicated; extras newest first (`birthtime`, then `mtime` / `ctime`)

Chat snapshots keep the validated input, but the native image tool may resize or re-encode references before upload, changing dimensions, format and fine detail. Original-byte upload is not guaranteed. Host media limits are separate from Stella's 20 MiB check and the requested output resolution. The in-process plugin path passes validated buffers directly to the runtime, without that chat-tool optimization.

### 4. Optional SOUL.md

Keep your own persona files. Merge `templates/SOUL.fragment.md` only if useful:

```markdown
## Image Capability

You can use the `stella-selfie` skill to generate persona-consistent selfies and photos.
When the user requests a picture of you, use their requested scene and camera style.
Examples: "send a pic", "send a selfie", "show me what you look like", "发张照片", "发自拍".

Follow the skill's configuration, image validation and delivery rules. If configuration
is incomplete, explain what is missing before generating or sending an image.
```

## Usage

Talk to the agent in natural language:

- “Send a selfie” — default mirror selfie; if the request has no scene details and timeline is available, it may use that scene
- “Send a cafe window selfie, 4K”
- “Send a third-person photo, 3:4”
- “Show me what you look like on the beach”

Explicit captions stay in the conversation reply, outside the image prompt. Direct selfies use first-person front-camera POV framing (close-up to chest-up, no phone or selfie-taking hand visible in frame). Internal preparation, generation dispatch and cleanup run silently without step-by-step progress narration or internal diagnostics in normal replies.

### Resolutions

| User says | Resolution |
| --- | --- |
| 2k, 2048, medium res, 中等分辨率 | `2K` |
| 1k, low res, 低分辨率 | `1K` |
| 4k, high res, ultra, 超清, 高分辨率 | `4K` |

If the user does not ask, omit resolution; the helper applies `2K` only when the selected model supports it. Include an aspect ratio only when the user asked for one. Stella never infers it from the prompt.

### Timeline continuity and persona priors

- **“Send a selfie.”** For a request without scene details (`Sparse`), reuse a Her v3.0 `[TIMELINE_ACTIVE_SCENE]` supplied by the host this turn with usable location, activity and appearance. Otherwise call `timeline_resolve({ query: "现在", mode: "read_only_fast" })` once.
- **“Show me that café from earlier.”** Reuse a matching fact from this chat or use `read_only` with the original time or event. The current scene cannot replace a past one.
- **“Another one, closer.”** Keep compatible visible details from the last successful shot of this event in this chat. Reframe for the new camera and respect the current macro phase. A photo alone never writes a timeline event.
- **“A new portrait at the beach.”** An independent creative brief skips timeline lookup. When a real transition is also requested, let Her finish it first, then check the new event ID.

The conversation Agent writes the complete prompt. Explicit details come first, then the selected scene, optional visual preferences in `persona/PERSONA_PROFILE.md` and everyday defaults. Ask for “the same café, red top, front-camera close-up” and the Agent keeps the café, replaces the old outfit and omits the phone, shoes and wide room view. A contrasting style takes priority over the profile.

The read-only `persona <agentId>` command returns visual preferences. `scene <scene.json>` checks Her results and selects visual details. Refresh defaults for new photos after relocation, environment or outfit changes. Current private owner-chat guidance may affect the tone of a short caption only. Preserve an explicit caption. Stella never reads `USER.md` or sends captions or interaction preferences to the image model.

Provide cities separately via `geography`, e.g. `{"source":"explicit","city":"FR/Paris"}`. Chat and plugins share an [offline catalog](assets/cities.md). Preparation appends a verified city label for outdoor views. For closed interiors omit automatic geography or validate an explicit city with `visible:false`. Omit unknown automatic cities and associated landmarks. A trip cannot inherit the home city. Ambiguous, absent or contradictory explicit matches require clarification (`CITY_UNVERIFIED`). Legacy free-text prompts remain compatible. Move cities out of the composition because arbitrary place names in prose cannot be verified reliably.

Timeline is optional and best-effort. Missing or failed data falls back to normal defaults. City/date/time anchors are scene context, not proof of live weather; Stella enables no search-grounding tool. Full rules: [timeline integration](references/timeline-integration.md).

### Chat delivery

The helper validates references and supplies native `image_generate` arguments. Chat uses the current conversation's actual Agent ID; chat has no main fallback. The host generates asynchronously and delivers to this conversation. Input snapshots are released in that same turn after the tool reads them. Failed preparation cleans up files it created, including partial writes; incomplete cleanup reports the directory for explicit cleanup. No polling, second send, cross-channel target, batch or Stella retry. Host attachments follow host retention; Stella does not promise they stay forever.

## Same-host plugin

Need the photo as bytes for preview, storage or publishing? Call `generateForPlugin`. The caller supplies the Stella skill directory and an optional `agentId` (uses exact `main` when omitted; missing bindings fail). This plugin default does not apply to chat. The adapter resolves the actual Agent identity, workspace and auth directory, calls `api.runtime.imageGeneration.generate` once, and returns `Buffer` + MIME or a safe error with generation outcome. Stella creates no material ID, path or persistent file.

See [the in-process adapter guide](references/plugin-integration.md). Calling plugins are not in this repository.

## Upgrading to 3.0

If you relied on directory-only references in 2.x, choose a primary photo and set `Avatar` before upgrading. For the migration checklist and local verification steps, see the [changelog](CHANGELOG.md) and [contributor guide](CONTRIBUTING.md).

### Earlier versions

Retired: skill-owned fal / laozhang SDKs and skill-specific key install, the old sender, `channel` / `target` / `--save-dir` / `count`, generated-image backups and material-library management. Host-native fal, OpenAI, MiniMax and other edit-capable providers can be selected with `config.model`. Remove leftover `Provider` fields and use `config.model` instead. Repeated requests are new generations.

## Local development

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run verify:bundle
npm run smoke -- --agent main
npm run sync:local -- --agent main
# Or choose an installation scope:
npm run sync:local -- --skills-dir /absolute/path/to/skills
npm run release:clawhub -- --prepare-only
```

Smoke only prepares/releases references for the three modes; it does not generate images or incur generation charges. Sync copies the runtime allowlist and retains user files, without WSL or runtime npm installation. Persona files are not synchronized. If CLI discovery fails, set `OPENCLAW_CLI_PATH` to the installed `openclaw.mjs`.

Release staging includes runtime files and a SHA256 manifest; preparing does not publish. Design and verification: [design](docs/google-native-design.md), [verification](docs/native-verification.md).

Official references: [image generation](https://docs.openclaw.ai/tools/image-generation), [plugin runtime](https://docs.openclaw.ai/plugins/sdk-runtime/media#api-runtime-imagegeneration), [skills config](https://docs.openclaw.ai/tools/skills-config).
