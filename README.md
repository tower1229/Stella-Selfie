# Stella Selfie · [简体中文](README_CN.md)

Make a single portrait in your private OpenClaw chat. Your Agent writes the image prompt, including framing, expression and light. Stella validates the references and uses OpenClaw's native image editor with your chosen reference images. Creative photography works independently.

| Direct selfie | Mirror selfie | Third-person portrait |
| --- | --- | --- |
| ![Direct selfie](./assets/Direct%20Selfie.jpg) | ![Mirror selfie](./assets/Mirror%20Selfie.jpg) | ![Third-person portrait](./assets/Third-Person%20Photo.jpg) |

## Install

Use OpenClaw `>=2026.12.21`, Node.js `>=24.22.1 <25 || >=26.12.1` and a trusted checkout. Back up the installed extension and configuration before upgrading. Review the requested capabilities.

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run verify:bundle
npm pack --offline --ignore-scripts
openclaw plugins install ./stella-selfie-5.0.0.tgz --accept-capabilities
openclaw plugins enable stella-selfie
```

Restart the Gateway after installation. The package has no runtime npm dependencies. The `coding` and `full` profiles support `stella_selfie`. Explicit host restrictions still apply.

## Choose your images and service

Write image fields on their own lines starting in column one. Fenced blocks, indented examples and HTML comments are ignored. Put HTML comments on separate lines.

Set a single `Avatar: assets/portrait.png` in your Agent workspace's `IDENTITY.md`. To allow additional references, optionally set `AvatarsDir: avatars`. Use your own authorized JPEG, PNG or WebP files, up to 20 MiB each. Default roots are the workspace's `assets` and `avatars` directories.

`IDENTITY.md` must be a UTF-8 file no larger than 1 MiB. Stella checks the image container and asks OpenClaw to decode the picture locally. A damaged main reference stops the request before generation. Damaged extras are skipped. If the returned image cannot be validated, Stella reports the possible charge without saving, sending or retrying it.

Set the following fields under `plugins.entries.stella-selfie.config` in `openclaw.json`.

```json
{"model":"google/gemini-nano-banana-3","AvatarMaxRefs":1,"AvatarBlendEnabled":true}
```

The selected host provider must support edits and the requested geometry. Set `model` explicitly to keep a different image model. `AvatarAllowedRoots` can replace the default roots with a list of authorized absolute directories. Increase `AvatarMaxRefs` to allow supplemental images. The main image must be valid. Unavailable extras are skipped. Stella strips location metadata and submits the validated in-memory bytes to the configured provider along with the Agent's prompt. Photos may incur charges.

## Take a photo

In your private owner WebChat, try “Take a portrait under a paper sky, framed through a bicycle wheel.” Asking for ideas alone should leave the camera idle. A shot uses one native image call without a separate approval. The chat receives a native attachment. Stella never changes your avatar.

An optional observation source can support current scenes and exact history via `resolvePublished`. The Agent chooses what appears in the frame. To return to a previous photo, mention a detail such as “the one by the window.” Lookup is free. A new angle creates a new picture. If the original observation is unavailable, the camera stops.

A handoff to OpenClaw can be unverified. Stella never requests a receipt. It retains up to 128 short-lived outcomes in memory for 30 minutes, with at most five relevant candidates per lookup. A pending submission holds its slot. No album or full prompt history is stored. A timeout may still incur a charge. There is no automatic retry.

## Upgrade from v4

Drain pending work before switching packages. Keep the previous bundle, configuration and workspace. Restart and start a fresh chat. Old proposals, commands and continuation IDs expire. Old preview parameters are rejected. The new chat tool requires `source`. To stop photography disable the plugin or restrict the tool through OpenClaw. To roll back, stop new work and restore the old package with compatible settings. Never resubmit an unknown request.

[Scene protocol](references/timeline-integration.md) · [Native API v2](references/plugin-integration.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT-0](LICENSE)
