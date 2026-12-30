# Stella Selfie — [English](README.md)

面向 OpenClaw `>=2026.12.21` 的人设一致性原生拍照插件（`stella-selfie`）。

`stella-selfie` 唯一拥有并注册 `stella_selfie` 工具，使用宿主原生参考图编辑与媒体存储将照片直接发回当前私聊。插件可完全独立运行；当与 `stella-timeline-plugin`（Her）安装在同一 Agent 工作区时，双方通过进程内 `SceneProvider v1` 协议**自动发现并联动**，不依赖加载顺序，无需额外互斥开关。

| 自拍照 | 镜像照 | 第三人称照片 |
| :---: | :---: | :---: |
| ![Direct Selfie](./assets/Direct%20Selfie.jpg) | ![Mirror Selfie](./assets/Mirror%20Selfie.jpg) | ![Third-Person Photo](./assets/Third-Person%20Photo.jpg) |

[3.0 升级说明](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md) · [安全反馈](SECURITY.md) · [MIT-0](LICENSE)

## 安装

要求 Node `>=24.22.1 <25 || >=26.12.1`，运行包零第三方 npm 依赖。

```sh
npm ci
npm run build
npm pack --offline --ignore-scripts
openclaw plugins install ./stella-selfie-3.0.0.tgz --accept-capabilities
```

本地源码快速同步：

```sh
npm run sync:local-openclaw -- --restart
```

## 配置

所有相机配置统一放在 `openclaw.json` 的 `plugins.entries.stella-selfie.config`：

```json
{
  "model": "google/gemini-3-pro-image",
  "AvatarBlendEnabled": true,
  "AvatarMaxRefs": 1
}
```

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `model` | `agents.defaults.mediaModels.image.primary` | 宿主已声明、支持参考图编辑的 `provider/model` |
| `AvatarBlendEnabled` | `true` | 是否融合 `AvatarsDir` 中的补充参考图 |
| `AvatarMaxRefs` | `1` | 包含主头像 `Avatar` 的参考图总数上限（最高 16 或模型 `maxInputImages`） |
| `AvatarAllowedRoots` | 工作区 `assets/` 与 `avatars/` | 非空绝对目录数组，替换默认授权目录 |

旧版 `skills.entries.stella-selfie` 配置与环境变量均已移除并被忽略。

### `IDENTITY.md`

在授权工作区目录内配置一行本地 `Avatar`（JPEG / PNG / WebP，单张上限 20 MiB），可选一行 `AvatarsDir`：

```markdown
Avatar: ./assets/avatar-main.png
```

参考图定位元数据（EXIF/GPS）会在内存中剥离后再发往生图模型，绝不修改原始文件。

## 独立与联动模式

- **独立模式**：未安装 Her 时，`stella_selfie` 自动工作在 `creative` 模式，仅根据用户明确给出的场景（`setting`）与可选已核实城市（`city`）生图。
- **与 Her 自动联动**：同工作区检测到 Her 注册的 `SceneProvider v1` 时，自动开启 `current` 与 `history` 模式，与插件加载顺序无关。工具注册、配置归属与版本升级始终由 `stella-selfie` 独占。
- **可选视觉偏好**：存在 `persona/PERSONA_PROFILE.md` 时只读读取 `aesthetic_bias`（夜间自动抑制白昼光线偏好词）。

详见[插件集成说明](references/plugin-integration.md)、[时间线联动说明](references/timeline-integration.md)与[离线城市表](assets/cities.md)。

## 本地开发

```sh
npm ci --ignore-scripts
npm run build
npm test
```

相关文档：[设计文档](docs/google-native-design.md)、[验证记录](docs/native-verification.md)、[三件套联动说明](docs/tri-suite/README.md)。
