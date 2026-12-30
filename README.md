# Stella Selfie — [简体中文](README_CN.md)

Persona-consistent native photo plugin (`stella-selfie`) for OpenClaw `>=2026.12.21`.

`stella-selfie` owns the `stella_selfie` tool in private chats. It uses OpenClaw's native reference image editor and outbound media store. With Her installed for the same agent and workspace, Stella discovers the current scene provider automatically in either load order.

| Direct selfie | Mirror selfie | Third-person photo |
| :---: | :---: | :---: |
| ![Direct Selfie](./assets/Direct%20Selfie.jpg) | ![Mirror Selfie](./assets/Mirror%20Selfie.jpg) | ![Third-Person Photo](./assets/Third-Person%20Photo.jpg) |

[3.0 migration](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT-0](LICENSE)

## Installation

Build and install the OpenClaw native plugin from a trusted checkout (Node `>=24.22.1 <25 || >=26.12.1`, zero runtime npm dependencies):

```sh
npm ci
npm run build
npm pack --offline --ignore-scripts
openclaw plugins install ./stella-selfie-3.0.0.tgz --accept-capabilities
```

Or synchronize directly from this repository:

```sh
npm run sync:local-openclaw -- --restart
```

## Configuration

All camera settings live exclusively under `plugins.entries.stella-selfie.config` in `openclaw.json`:

```json
{
  "model": "google/gemini-3-pro-image",
  "AvatarBlendEnabled": true,
  "AvatarMaxRefs": 1
}
```

| Option | Default | Description |
| --- | --- | --- |
| `model` | `agents.defaults.mediaModels.image.primary` | Host-declared native image editing model (`provider/model`) |
| `AvatarBlendEnabled` | `true` | Include supplementary local references from `AvatarsDir` |
| `AvatarMaxRefs` | `1` | Total references including the primary `Avatar` (capped at `16` or model `maxInputImages`) |
| `AvatarAllowedRoots` | workspace `assets/` and `avatars/` | Non-empty absolute directory array replacing defaults |

Legacy `skills.entries.stella-selfie` config and environment variables are ignored.

### `IDENTITY.md`

Set one local `Avatar` line (JPEG / PNG / WebP, max 20 MiB) inside the authorized workspace directory, and optionally one `AvatarsDir` line:

```markdown
Avatar: ./assets/avatar-main.png
```

Location metadata (EXIF/GPS) is stripped from reference buffers in memory before dispatch; original files are never modified.

## Standalone vs Linked Mode

Creative shots use a preset setting, optional city and framing. The tool rejects unknown settings and asks the assistant to clarify unsupported requests such as a custom costume before shooting.

- **Standalone**: When Her (`stella-timeline-plugin`) is not installed for the current agent workspace, `stella_selfie` operates in `creative` mode and asks for an explicit `setting` (and optional verified `city`).
- **Current photos with Her.** After validating the workspace, model and avatar, Stella asks `SceneProvider v2` to `observeCurrent`. Even a first message like “Send me a selfie” can establish a scene. Her checks the persona, local time and recent events. The next answer can use the same event, outfit and lighting. A `SceneProvider v1` host can only read an existing scene.
- **Retakes and history.** Use `intent: "previous"` for a closer view of the last scene in the same session. Use `intent: "history"` with `historyQuery` for an earlier event. Both render a new image without changing the current event. Missing context or failed validation stops the shot.
- **Mirror framing.** Mirror shots request a head-to-toe view by default. Use `composition: "closer"` to show upper-body details such as the collar and cuffs. The image model controls the final crop. Stella never automatically reshoots a cropped image.
- **Optional visual preferences**: When `persona/PERSONA_PROFILE.md` exists, `aesthetic_bias` is read as read-only style input (suppressed for daylight bias terms at night).

See [plugin integration](references/plugin-integration.md), [timeline integration](references/timeline-integration.md), and the [offline city catalog](assets/cities.md).

## Development

```sh
npm ci --ignore-scripts
npm run build
npm test
```

Design notes: [native design](docs/google-native-design.md), [verification](docs/native-verification.md), and [tri-suite overview](docs/tri-suite/README.md).
