# Stella Selfie · [English](README.md)

在本人私聊里创作一张照片。Agent 负责构图、表情、动作、环境与光影。Stella 核实请求，使用 OpenClaw 原生图像服务和参考图。独立安装即可拍摄创作照。

| 直接自拍 | 镜面自拍 | 第三人称人像 |
| --- | --- | --- |
| ![直接自拍](./assets/Direct%20Selfie.jpg) | ![镜面自拍](./assets/Mirror%20Selfie.jpg) | ![第三人称人像](./assets/Third-Person%20Photo.jpg) |

## 安装

使用 OpenClaw `>=2026.12.21` 和 Node.js `>=24.22.1 <25 || >=26.12.1`。升级前先备份已安装的扩展和配置。检查可信源码及申请的能力，然后在项目根目录执行以下命令。

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run verify:bundle
npm pack --offline --ignore-scripts
openclaw plugins install ./stella-selfie-5.0.0.tgz --accept-capabilities
openclaw plugins enable stella-selfie
```

重启 Gateway，在本人 WebChat 主会话或私有 dashboard 中使用。`coding` 与 `full` 默认支持 `stella_selfie`，宿主另行设置的限制继续生效。插件没有运行时 npm 依赖。

## 设置参考图和模型

图片声明必须独占顶层行，从第一列开始。HTML 注释、缩进示例和代码围栏中的行都不参与选图。不要在声明所在行混写 HTML 注释。

在 Agent 工作区 `IDENTITY.md` 设置唯一的 `Avatar: assets/portrait.png`。允许额外参考图时可以加 `AvatarsDir: avatars`。请只使用你有权发送的 JPEG、PNG 或 WebP 图片，每张上限 20 MiB。默认只允许工作区的 `assets` 和 `avatars` 目录。

`IDENTITY.md` 使用 UTF-8 编码，文件上限为 1 MiB。Stella 会检查图片结构，并通过 OpenClaw 在本机解码。主图无效时停止拍摄，补充图无效时跳过该图。服务返回的图片未通过校验时，会提示可能已收费，不保存、不发送，也不自动重拍。

在 `openclaw.json` 的 `plugins.entries.stella-selfie.config` 中设置以下字段。

```json
{"model":"google/gemini-nano-banana-3","AvatarMaxRefs":1,"AvatarBlendEnabled":true}
```

要沿用其他模型，请显式设置 `model`。模型须支持参考图编辑和所选画幅。`AvatarAllowedRoots` 可用绝对目录列表替换默认目录。调大 `AvatarMaxRefs` 才会加入补充图。主图无效时停止，补充图不可用时跳过。插件去除参考图中的位置元数据，校验后将内存中的图像和 Agent 的摄影提示交给所选服务。拍摄可能产生费用。

## 拍一张

在本人私聊里说“想象一片纸做的天空，从自行车轮之间给我拍张人像”。Agent 可以直接拍摄并通过原生附件交付。只想讨论构图时，无需调用相机。Stella 不改写头像或人格资料。

实景通过可选的 `resolvePublished` 协议核实原观察。要换个角度时，直接说“窗边那张，镜头再低一点”。查找免费，复拍会生成新图片。不能重取原取景时停止。没有来源也可独立创作。

交给宿主后可能无法核实送达情况，无需签收。相机在内存中保留最多 128 条近期结果，完成后有效 30 分钟。每次只列出最多五个相关候选，执行中的请求保留原位置。没有额外相册，不保存完整提示历史。超时或结果未知时仍可能收费，插件不自动重拍。

## 从 v4 升级

先排空旧运行，备份原包、配置和工作区。替换插件并重启，开启新会话。旧请求、命令和续拍编号均失效。新版聊天工具必须指定 `source`，旧预览参数不会触发生图。停用时禁用插件或使用宿主策略限制该工具。回退时停止新任务，恢复兼容的旧包和设置。不要重放结果未知的请求。

[场景协议](references/timeline-integration.md) · [同宿主 API v2](references/plugin-integration.md) · [更新记录](CHANGELOG.md) · [参与开发](CONTRIBUTING.md) · [安全](SECURITY.md) · [许可](LICENSE)
