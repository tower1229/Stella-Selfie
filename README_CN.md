# Stella Selfie — [English](README.md)

面向 OpenClaw `>=2026.12.21` 的人设一致性原生拍照插件（`stella-selfie`）。

`stella-selfie` 独立注册 `stella_selfie`，通过宿主原生图片编辑和媒体存储将照片交给当前私聊。安装同一工作区的 Her 后，两者按 Agent 自动联动，加载顺序不限。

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

- **独立拍摄。** 没有匹配的 Her 时，明确给出场景 `setting`，可另传已核实的城市 `city`，按创作处理。
- **创作范围。** 可选预设场景、城市和镜头。任意布景与指定戏服不在此接口内。工具要求助手遇到无法表达的请求先澄清，禁止擅自替换场景。参数校验会拒绝预设以外的值。
- **首句自拍。** “发张自拍”也能开场。Stella 核验权限、工作区、模型和头像后，调用 `SceneProvider v2` 的 `observeCurrent`。Her 优先复用有效事件，可根据人物档案、当地时刻和近期经历补出一段日常活动。随后问“你在干嘛”能接上同一现场。仅有 `SceneProvider v1` 时保持只读。
- **回看。** “刚才那张近一点”用 `intent: "previous"`，按同一会话中上一张的事件和观察时刻重绘。其他历史照片用 `intent: "history"` 和 `historyQuery`。两种方式都不改变现在。查不到就说明原因。
- **画面。** 服装、季节、昼夜由 Her 确定。Stella 依据镜头裁剪可见细节，档案中的 `aesthetic_bias` 只影响色调。当前取景失败不自动重试或换成创作照。
- **对镜构图。** `mode: "mirror"` 默认请求从头到脚的全身照，`composition: "closer"` 请求腰部以上的衣领、袖口等细节。最终裁切由图像模型决定，插件不自动付费重拍。

详见[插件集成说明](references/plugin-integration.md)、[时间线联动说明](references/timeline-integration.md)与[离线城市表](assets/cities.md)。

## 本地开发

```sh
npm ci --ignore-scripts
npm run build
npm test
```

相关文档：[设计文档](docs/google-native-design.md)、[验证记录](docs/native-verification.md)、[三件套联动说明](docs/tri-suite/README.md)。
