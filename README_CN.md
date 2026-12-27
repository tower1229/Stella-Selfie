# Stella Selfie — [English](README.md)

让 OpenClaw 助手真正「长得像自己」。

Stella 用 OpenClaw 原生生图，按人设拍出外观一致的自拍和照片——不是随机换脸，也不是每次都是另一个人。默认 Gemini Pro，也可换成宿主已配置且能做参考图编辑的其他原生模型。支持直接自拍、镜面自拍、第三人称照片三种模式，可叠加多张本地参考图。聊天里的普通请求会把一张图发到当前会话；同宿主 plugin 则直接拿到图片 Buffer，由调用方自己做预览、存储和发布。

|                     自拍照                     |                     镜像照                     |                       第三人称照片                       |
| :--------------------------------------------: | :--------------------------------------------: | :------------------------------------------------------: |
| ![Direct Selfie](./assets/Direct%20Selfie.jpg) | ![Mirror Selfie](./assets/Mirror%20Selfie.jpg) | ![Third-Person Photo](./assets/Third-Person%20Photo.jpg) |

旧 Skill 默认使用 `google/gemini-3-pro-image`，模型支持时使用 2K、单图、不指定画幅。Stella 不额外保存生成图片，即使用户明确要求副本。

[3.0 升级说明](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md) · [安全反馈](SECURITY.md) · [MIT-0](LICENSE)

## 原生拍照工具

OpenClaw 2026.12.21 的本人私聊可以直接使用 `stella_selfie`。每次请求由宿主保存一张原图并回到当前会话，无需执行脚本或另发消息。从可信源码构建，安装前核对插件申请的能力。

```sh
npm ci
npm run build
npm pack --offline --ignore-scripts
openclaw plugins install ./stella-selfie-3.0.0.tgz --accept-capabilities
```

在当前 Agent 的 `IDENTITY.md` 设置本地 `Avatar`，默认从工作区的 `assets` 或 `avatars` 取图。在 `agents.defaults.mediaModels.image.primary` 配好支持参考图编辑的模型和认证。拍摄会把选定的参考图和画面描述发送给该提供方，可能产生费用。

- **独立使用**　明确说出拍摄场景，例如“在公园拍一张自拍”。未接入 Her 时，工具无法读取角色的当前现场。
- **与 Her 联动**　启用 `plugins.entries.stella-timeline-plugin.config.selfie.enabled`，再把 `plugins.entries.stella-selfie.config.standalone` 设为 `false`。由 Her 注册唯一的拍照工具。真实换装或移动先由 `timeline_transition` 记录，取景只读现场。
- **授权范围**　受限配置需在目标 Agent 的 `tools.alsoAllow` 追加 `stella_selfie` 和需要的时间线工具，保留原有限制。将 `skills.entries.stella-selfie.enabled` 设为 `false`，安装后重启网关。

配置归属和镜头示例见[原生调用说明](references/plugin-integration.md)。下方安装、配置和脚本操作供旧 Skill 使用。

## 安装

**安装时必须为每个 Agent 配置主头像。** 请自行准备本地图片，并在对应工作区的 `IDENTITY.md` 中设置 `Avatar`。Stella 每次生图前都会校验主头像，不会创建或修改 `IDENTITY.md`，也不会生成或替换头像。

```bash
clawhub install stella-selfie
```

> 或者从 [ClawHub](https://clawhub.ai/skills/stella-selfie) 下载安装包，手动安装。

已验证 OpenClaw 2026.10.9。宿主须兼容 `image_generate`、provider 清单和 Agent 解析接口，并使用宿主支持的 Node 版本（基线 `>=24.22.1 <25` 或 `>=26.12.1`）。运行包没有 npm 依赖。通过 OpenClaw 原生 provider/auth 配置所选 Agent 的生图认证，旧的 skill 专用 key 不会自动迁移。

请安装到目标宿主、profile 和工作区作用域。本次请求需要 `image_generate`、写入请求 JSON、运行参考图准备/清理脚本的权限，并能读取实际 Agent 工作区。

> **Windows PowerShell**：完整 Node 路径前加 `&`；临时请求文件用 `Remove-Item -LiteralPath` 清理。等准备/清理进程结束后再继续，不要把进程完成通知当成图片完成事件。

## 配置

### 1. OpenClaw `openclaw.json`

非敏感配置放在 `skills.entries.stella-selfie.config`：

```json
{
  "model": "google/gemini-3-pro-image",
  "AvatarBlendEnabled": true,
  "AvatarMaxRefs": 3
}
```

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `model` | `google/gemini-3-pro-image` | 宿主已声明、且支持参考图编辑的原生图片模型 |
| `AvatarBlendEnabled` | `true` | 是否融合 `AvatarsDir` 里的额外参考图；`false` 时只用主图 `Avatar` |
| `AvatarMaxRefs` | `3` | 包含主头像。单参考图模型请设为 `1`。上限取 `16` 与模型 `maxInputImages` 中较小者，模型未声明时上限为 `5` |
| `AvatarAllowedRoots` | 工作区 `assets/`、`avatars/` | 非空绝对目录数组，**替换**默认允许根 |

`AvatarBlendEnabled` / `AvatarMaxRefs` / `AvatarAllowedRoots` 仍可读旧环境变量。优先级：config → 进程 env → skill env → 默认值。指向工作区外的符号链接 / junction 不会自动授权其目标。

### 2. IDENTITY.md

将主头像放到 Agent 工作区的 `assets/avatar-main.png`，也可以使用其他已授权路径。在 `IDENTITY.md` 中保留一行 `Avatar` 和最多一行 `AvatarsDir`。已有空白占位行时直接填入路径，重复声明会停止生图。如有行尾注释，请在 `#` 前加空格。

```markdown
Avatar: ./assets/avatar-main.png
```

- `Avatar` 必填。之前只配置了 `AvatarsDir` 的用户，可以直接选用其中一张照片，例如 `Avatar: ./avatars/main.jpg`。
- `AvatarsDir` 可选。如需补充同一角色的其他照片，可另加一行 `AvatarsDir: ./avatars`。即使目录中有可用图片，主头像缺失或无效时也会停止生图。
- `AvatarsURLs` 会被忽略，只使用已授权的本地图片。

### 3. 图片要求

以下要求适用于主头像和可选的补充参考图。

- JPEG / PNG / WebP，签名匹配，每张不超过 20 MiB
- 须为同一角色，关键特征稳定
- 不同风格、场景、穿搭和表情更有助于一致性
- 主头像始终排在第一位，按真实路径去重。额外图片按 `birthtime` 优先，再 `mtime` / `ctime`，新到旧

聊天快照会保留校验后的输入，但原生图片工具可能在上传前缩放或重新编码参考图，从而改变尺寸、格式和细节，不保证原始字节上传。宿主媒体限制、Stella 的 20 MiB 校验、以及请求的成品分辨率分开管理。同宿主 plugin 路径会直接传递校验后的 Buffer，不经过聊天工具的这一步优化。

### 4. 可选 SOUL.md

保留你自己的人格文件。`templates/SOUL.fragment.md` 仅供按需合并：

```markdown
## Image Capability

You can use the `stella-selfie` skill to generate persona-consistent selfies and photos.
When the user requests a picture of you, use their requested scene and camera style.
Examples: "send a pic", "send a selfie", "show me what you look like", "发张照片", "发自拍".

Follow the skill's configuration, image validation and delivery rules. If configuration
is incomplete, explain what is missing before generating or sending an image.
```

## 用法

配置好后，直接用自然语言对 OpenClaw agent 说：

- “发张自拍”：默认镜面自拍；没给场景细节且时间线可用时，也可能用时间线场景
- “发张窗边的自拍，4K”
- “发张第三人称照片，3:4”
- “让我看看你在海滩上的样子”

用户明确提供的配文留在会话回复里，不混进提示词。直接自拍采用第一人称前置镜头视角（近景到胸部以上，画面中不出现手机或拿手机的手）。内部准备、发起生图与清理步骤均静默执行，正常回复不播报内部流程或诊断细节。

### 分辨率

| 用户说 | 分辨率 |
| --- | --- |
| 2k、2048、medium res、中等分辨率 | `2K` |
| 1k、low res、低分辨率 | `1K` |
| 4k、high res、ultra、超清、高分辨率 | `4K` |

用户没提分辨率时不要写入请求；辅助脚本仅在所选模型支持时默认补 `2K`。只有用户明确指定画幅时才传入宽高比，不会从提示词里猜测。

### 与时间线及人设先验联动

- **“发张自拍。”** 这类没给场景细节的请求称为 `Sparse`。优先使用宿主本轮注入的 Her v3.0 `[TIMELINE_ACTIVE_SCENE]`。缺少地点、活动或外观时，通过 `timeline_resolve({ query: "现在", mode: "read_only_fast" })` 只读查询一次。
- **“刚才那个咖啡馆，来一张。”** 优先复用本次对话中明确对应的场景。需要重新查询时用 `read_only` 和原时间或事件，不用当前场景替代过去的场景。
- **“再近一点，换成前置。”** 同一事件可沿用本对话上一张成功照片里的穿搭、光线和道具，再按新镜头裁剪。事件切换后以新场景和阶段为准。拍照本身不写时间线。
- **“在海边拍一张独立写真。”** 独立创作跳过时间线。用户要求先实际转场再拍时，先让 Her 完成切换，再核对新事件 ID。

会话 Agent 按用户明确要求、所选时间线场景、可选的 `persona/PERSONA_PROFILE.md` 视觉偏好、日常默认值的顺序补全画面。例如“刚才那个咖啡馆，换件红色上衣，前置近拍”，Agent 会保留咖啡馆、替换旧穿搭，去掉手机、鞋裤和房间全景。用户指定的反差风格优先于人设默认风格。

只读命令 `persona <agentId>` 提供视觉偏好，`scene <scene.json>` 校验时间线结果并提取可见细节。迁居、穿搭或环境变化后，新照片重新读取适用的默认值。仅在已确认的本人私聊中，宿主本轮提供的互动偏好可影响简短配文的语气。用户指定的配文原样保留，自拍不读取 `USER.md`，不把配文或偏好发给生图模型。

城市只通过 `geography` 传入。例如在指定巴黎拍摄时使用 `{"source":"explicit","city":"FR/Paris"}`。聊天和插件共用[离线城市表](assets/cities.md)，`prepare` 只在画面可见室外时追加核实后的地名。封闭室内省略自动城市，指定城市可用 `visible:false` 仅校验。自动场景无法确认城市时省略城市及相关地标，旅行场景不回填常住地。明确指定的城市不存在于表中、重名或与省州、时区冲突时，返回 `CITY_UNVERIFIED` 并先澄清。旧版自由文本保持兼容，调用方应把城市移出提示词，任意自然语言中的地名无法逐一核实。

时间线不可用或数据无效时，保留用户要求，用兼容的默认值补全。仅凭城市和时间无法确认实际天气，Stella 不会主动查询天气。详细规则见 [timeline 说明](references/timeline-integration.md)。

### 聊天交付

辅助脚本校验参考图并准备原生 `image_generate` 参数。聊天必须使用当前会话的实际 Agent，不会回退到 `main`。宿主异步生成并交付到当前会话。参考图临时快照在工具读取后、于本次请求内清理。准备失败会清理本次创建的文件，包括部分写入的文件，无法清理时报告目录供明确清理。不增加轮询、二次发送、跨渠道目标、批量或 Stella 重试。附件保留期由宿主管理，不承诺永久可用。

## 同宿主 plugin

需要把照片当成字节去做预览、入库或发布？调用 `generateForPlugin`。调用方提供 Stella skill 目录和可选 `agentId`（未传 `agentId` 时使用 `main`，绑定不存在时报错）。这条 plugin 默认不适用于聊天。适配器解析实际 Agent 身份、工作区和认证目录，单次调用 `api.runtime.imageGeneration.generate`，返回 `Buffer` + MIME 或带生成结果状态的明确错误。Stella 不创建持久素材 ID、路径或文件。

接入说明见 [同进程适配](references/plugin-integration.md)。调用方 plugin 不在本仓库。

## 升级到 3.0

从 2.x 升级时，如果之前只靠目录里的图片生图，请先从中选一张设置为 `Avatar`。其他变更和本地验证步骤见[升级说明](CHANGELOG.md)和[贡献指南](CONTRIBUTING.md)。

### 早期版本

已退役：skill 自带的 fal / laozhang SDK 和 skill 专用 key 安装、旧 sender、`channel` / `target` / `--save-dir` / `count`、生成图片备份和素材库管理。宿主原生 fal、OpenAI、MiniMax 等能做参考图编辑的模型可用 `config.model` 选择。删掉旧 `Provider` 字段，改用 `config.model`。重复请求会发起新生成。

## 本地开发

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run verify:bundle
npm run smoke -- --agent main
npm run sync:local -- --agent main
# 也可明确指定安装作用域：
npm run sync:local -- --skills-dir /absolute/path/to/skills
npm run release:clawhub -- --prepare-only
```

smoke 只准备并清理三种模式的参考图，不调用生图、不产生生图费用。本地同步只复制运行白名单、保留用户文件，不依赖 WSL 或运行时 npm 安装，也不覆盖人格文件。找不到 CLI 时，可设置 `OPENCLAW_CLI_PATH` 指向已安装的 `openclaw.mjs`。

暂存包只包含运行文件并生成 SHA256 清单，准备包不代表发布。设计与验证边界见 [设计文档](docs/google-native-design.md)、[验证记录](docs/native-verification.md)。

官方依据：[原生图片生成](https://docs.openclaw.ai/tools/image-generation)、[plugin runtime](https://docs.openclaw.ai/plugins/sdk-runtime/media#api-runtime-imagegeneration)、[skills 配置](https://docs.openclaw.ai/tools/skills-config)。
