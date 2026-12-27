# 生图与同宿主调用

先确认用户在改聊天工具、插件 API 还是提供模型的 provider。对照[原生生图](https://docs.openclaw.ai/tools/image-generation)、[媒体 API](https://docs.openclaw.ai/plugins/sdk-runtime/media)和[运行时示例](https://docs.openclaw.ai/plugins/architecture-internals/runtime-helpers)。模型配置、实际可用 provider、参考图编辑能力和工具权限需分别核实。

## 原生自拍工具

先看 `scripts/native.ts`。独立模式由 Stella 注册 `stella_selfie`，使用创作场景。启用 Her 的自拍联动时由 Her 注册一次，并传入本轮时间线读取接口。检查 `standalone`、Her 的 `selfie.enabled` 和目标 Agent 的工具权限。

- `scripts/camera.ts` 核对本人私聊、Agent 与工作区，调用 `generateForPlugin`，通过宿主媒体接口保存图片并用 `sourceReply` 回图。这里无需执行外部脚本，也不要额外调用 `image_generate`。
- `scripts/camera-composition.ts` 从现有场景构图。当前拍摄用 `read_only_fast`，回忆用 `read_only` 重绘过去的场景，创作跳过现场。参考 [场景与拍摄](../../../../docs/tri-suite/scene-and-photo.md) 确认城市和具体场所何时可见。
- 本仓用 `tests/camera.test.ts` 和 `tests/photo-scene.test.ts` 核对权限、镜头与失败路径。联动时 Her 使用自己的相机快照，修改后按[联合开发说明](../../../../docs/tri-suite/README.md)同步并复验。

## 旧版聊天技能与同宿主接口

在 `package.json` 的 `name` 为 `stella-selfie` 时使用下面的项目约定。路径从仓库根解析。

| | 旧版聊天技能 | 同宿主插件 |
| --- | --- | --- |
| 从哪里追踪 | 根 `SKILL.md` → `scripts/skill.ts` → `scripts/chat.ts`、`scripts/native-cli.ts` | `references/plugin-integration.md` → `scripts/plugin.ts` 的 `generateForPlugin` |
| Agent | 必须使用当前会话的实际 ID，CLI 返回对应的工作区和 `agentDir` | 调用插件传入真实 API 和 `listAgentIds`。只有省略 ID 才默认 `main`，未知 ID 在解析路径前失败 |
| 输入 | Agent 组装最终提示词。按 `references/timeline-integration.md` 判断是否需要只读场景，独立创作可跳过。`prepare` 返回工具参数与临时引用 | 调用方给完整提示词。适配器直接传校验后的参考图字节，无需读取时间线或创建聊天快照 |
| 输出 | 原样提交一次 `image_generate`，由宿主异步交付。区分辅助进程结束、任务被接受和图片完成 | 一次 `api.runtime.imageGeneration.generate`，向调用方返回一张图片的 `Buffer` 和 MIME。预览、保存和对外发布归调用方 |
| 回归 | `tests/chat.test.ts`、`tests/native-cli.test.ts`、`tests/prompt-fusion.test.ts` | `tests/plugin.test.ts`。核对 Agent、认证目录、请求字段、返回字节及失败后调用次数 |

共同入口 `prepareImageRequest` 负责模型和参考图校验。优先覆盖错误 Agent、必需主头像缺失、路径越界及模型不支持编辑时生成调用为零。保护原图和 `IDENTITY.md`。超时后上游结果可能未知，禁止自动重复生成。不要将缓冲区、凭据或原始配置写入诊断。

聊天快照释放取决于宿主何时读完输入。当前契约在工具调用返回后释放本次引用，调用失败或无法发起时也要清理。升级时核对读取时机，验证部分写入及清理失败。不要等异步交付后再清理，也不要在工具读取前删除输入。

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

3. **旧版聊天技能**。对照目标版本的 [CLI](https://docs.openclaw.ai/cli/infer) 检查 `agents list` 和 `infer image providers` 的 JSON 结构与 `parseProviderInventory`。用 `npm run verify:bundle` 验证构建后的脚本和离线 CLI 夹具。需要真实调用时先核实授权、Agent、费用和交付目标。
