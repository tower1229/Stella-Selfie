# Changelog

## 3.0.0 (unreleased)

- Ask for clarification when a creative setting or costume cannot be represented by the camera presets.

- Request space below the feet in full-length mirror shots and keep the foreground clear of duplicate hands or phones.
- Preserve distinct outer-layer colors when a texture such as 垂坠感 separates the color from the garment name.
- Describe direct selfies from the front lens and treat the ongoing activity as background to the shot.

- Add the native `stella_selfie` tool for private chats and a versioned module for Her. The active plugin owns camera settings. Reference metadata is removed in memory. The original image and optional caption are delivered through OpenClaw.

- Verify structured cities offline in chat and plugin requests. Omit uncertain automatic geography and clarify explicit ambiguous cities before generation.
- Check access, model, framing and authorized avatars before asking Her for a current scene. SceneProvider v2 lets Her resolve a first-message selfie and reuse the event in the next answer. SceneProvider v1 remains read-only.
- Use Her's lighting and actual outfit. The camera no longer adds seasonal layers. Revisit the last shot in the same session with `intent: "previous"` or ask for a historical scene without advancing the timeline.
- Refresh verified Zhuang-Yan home and environment hints after a move. Keep owner-chat tone guidance and captions out of the image request.

Set a primary `Avatar` in each Agent’s `IDENTITY.md` before upgrading. `AvatarsDir` is optional. Stella leaves your identity file and photos unchanged. Explicit requests take priority over timeline details, and the Agent now finishes direct selfie framing before sending the prompt.

### Migrating from 2.x

- Set exactly one `Avatar` in the bound Agent's `IDENTITY.md`. Directory-only configurations must pick a primary photo. If the photo already lives in `avatars/`, use a line such as `Avatar: ./avatars/main.jpg`. No file copy is needed.
- Keep at most one optional `AvatarsDir`. Replace blank placeholders in place. Duplicate keys yield `IDENTITY_UNREADABLE`. A missing or invalid primary photo yields `NO_VALID_REFERENCE` even when extra photos are available.
- Check that `AvatarAllowedRoots` includes the primary image if you replaced the default roots. Paths can contain a literal `#`. Separate a trailing comment from a path with whitespace.
- Stella reads the identity and original images without changing them. There is no automatic avatar generation or replacement.

### Prompt and CLI changes

The conversation Agent selects the view, resolves explicit requirements against the eligible scene and optional visual hints, and crops the description before calling `prepare`. A direct selfie keeps only the face, upper body and nearby context. The optional read-only `persona <agentId>` helper returns visual hints from the current Agent's workspace.

Chat and plugin requests still use `schemaVersion: 1` and require a complete `prompt`. Development builds that attached separate scene or style hints must move their decisions into the final prompt. Those hints are ignored by chat preparation. The same-host `generateForPlugin` interface still returns a single image buffer.

### 从 2.x 升级

在实际 Agent 的 `IDENTITY.md` 中保留一行 `Avatar`、最多一行 `AvatarsDir`。以前只配置了目录的用户可以直接选用其中一张照片，例如 `Avatar: ./avatars/main.jpg`。请填入已有空白行，避免重复声明。自定义授权目录时确保主头像位于授权范围内。Stella 不会改写身份文件或替换头像。

会话 Agent 在生成前处理场景冲突和直接自拍的取景。开发版调用方请把最终提示词写进 `prompt`，单独附带的场景和风格字段不再参与拼接。
