# 生图与同宿主调用

先确认用户在改聊天工具、插件 API 还是提供模型的 provider。对照[原生生图](https://docs.openclaw.ai/tools/image-generation)、[媒体 API](https://docs.openclaw.ai/plugins/sdk-runtime/media)和[运行时示例](https://docs.openclaw.ai/plugins/architecture-internals/runtime-helpers)。模型配置、实际可用 provider、参考图编辑能力和工具权限需分别核实。

## 原生自拍工具

从 `scripts/native.ts` 跟到 `scripts/scene-provider-protocol.ts`。仅 `stella-selfie` 注册 `stella_selfie`。创建工具实例时按 Agent 和工作区实际路径优先发现进程内的 `SceneProvider v2`，兼容只读的 `SceneProvider v1`。没有匹配的提供者时，独立拍摄需要明确指定 `setting`。检查 `plugins.entries.stella-selfie.config` 和目标 Agent 的工具权限。

- `scripts/camera.ts` 核对本人私聊、Agent 与工作区，调用 `generateForPlugin`，通过宿主媒体接口保存图片并用 `sourceReply` 回图。这里无需执行外部脚本，也不要额外调用 `image_generate`。
- `scripts/camera-composition.ts` 从现有场景构图。预检模型、工作区和头像后，当前拍摄用 `observeCurrent`，只有 v1 时用 `read_only_fast`。上张照片用 `revisitScene`，历史查询用 `read_only`，创作跳过现场。核对 Her 的观察时刻、室内外、光照与实际穿着，相机不能另添保暖层。参考 [场景与拍摄](../../../../docs/tri-suite/scene-and-photo.md) 确认城市和具体场所何时可见。
- 本仓用 `tests/camera.test.ts` 和 `tests/photo-scene.test.ts` 核对权限、镜头与失败路径。按[联合开发说明](../../../../docs/tri-suite/README.md)核对两种加载顺序、一次性读取凭证、同轮转场与回图。已联动但取景失败时停止拍摄。

## 同宿主图片接口

[插件接口](../../../../references/plugin-integration.md)中的 `generateForPlugin` 由 `scripts/plugin.ts` 实现。调用方提供真实 API、`listAgentIds` 和完整提示词，接收图片字节和 MIME，自行负责保存与交付。用 `tests/plugin.test.ts` 核对 Agent、认证目录、参考图、模型能力、请求参数和失败后的调用次数。无有效头像或模型不支持参考图编辑时，不发起生成。超时后不自动重试，诊断不得输出图片字节、凭据或原始配置。

## 如何验证宿主升级

曾有官方示例对同一字段写法不一致。`docs/native-verification.md` 记录了 `listProviders({ config })` 和 `generate({ cfg, ... })` 的区别。不要机械统一字段名。按[版本核对方法](compatibility.md)找到实际包，针对本次变化选择验证。

1. **公开类型**。从仓库根用项目支持的 Node 和可信开发依赖中的 TypeScript 运行 [SDK 检查](../scripts/check-stella-sdk.mjs)，传入目标安装包的绝对目录。它用该包的类型导出编译[契约测试](../scripts/tests/stella-sdk.mts)，检查 Stella 接口、Agent 列表、provider 查询和生成参数、返回值。无产物，不启动宿主。

   ```sh
   node .codex/skills/openclaw-ecosystem-dev/scripts/check-stella-sdk.mjs "<openclaw-dir>"
   ```

   退出码 0 表示上述调用通过类型检查，1 时检查编译诊断，2 表示参数、包或类型导出无法用于检查。脚本跳过声明文件内部的全面校验。缺少工具或声明时标记未验证，避免宽化类型来消除诊断。修改检查器时用 `node --test .codex/skills/openclaw-ecosystem-dev/scripts/tests/check-stella-sdk.test.mjs` 验证错误字段和缺失导出会被发现。

2. **实际调用**。用 `tests/plugin.test.ts` 核实传给两个方法的参数。对可信的本机宿主，构建后可使用已有离线探针。它会加载宿主代码、注入合成 provider 并清理临时工作区。

   ```sh
   node scripts/verify-plugin-runtime.mjs "<openclaw-dir>"
   ```

   探针模拟了 `listProviders`，只覆盖合成请求经过宿主生成函数并返回图片的路径。若探针依赖的导出已变，单独定位验证工具的兼容性。不能据此推断真实 provider 认证、异步交付或插件下游成功。
