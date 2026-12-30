# 庄颜、Her 与 Stella-Selfie 联合方案

当前开发分支采用语义化访谈、Her 时间线和独立的 Stella 原生插件。旧版联合用例中的菜单步骤保留作历史对照。

用户输入自己的 MBTI，查看搭档推荐，再确认角色与相处偏好。聊到她正在逛街时，一句“给我看看”就能收到符合当时场景的自拍。生活随时间推进，回忆和想象也有各自的拍摄方式。

[庄颜访谈与人格设计](persona.md) · [Her 和 Stella 的现场与拍照](scene-and-photo.md) · [联合验收手册](acceptance.md) · [原版 40 条用例和合成数据](scenarios.json)

## 在新设备上继续开发

本轮三个开发分支如下。首次检出可在同一个空目录执行下面的命令。已检出的仓库先核对分支和本地改动，再在对应分支执行 `git pull --ff-only`。

```sh
git clone --branch dev https://github.com/tower1229/Stella-Selfie.git
git clone --branch refactor/v3-openclaw-2026-12 https://github.com/tower1229/Her.git
git clone --branch dev https://github.com/tower1229/Zhuang-Yan.git
```

三个项目可各自构建。选择满足各仓库 `package.json` 和目标宿主要求的 Node.js 版本。首次检出时在每个仓库根目录分别执行 `npm ci --ignore-scripts`，再运行对应检查。

| 仓库 | 本地检查 |
| --- | --- |
| Stella-Selfie | `npm run build`、`npm test`、`node --test .codex/skills/openclaw-ecosystem-dev/scripts/tests/check-stella-sdk.test.mjs` |
| Her | `npm run verify`，隔离网关测试用 `npm run test:e2e` |
| Zhuang-Yan | `npm run verify`，隔离安装测试用 `npm run test:integration` |

两个插件独立构建。协议变更时保持 Her 的 `src/runtime/scene_provider_protocol.ts` 和 Stella 的 `scripts/scene-provider-protocol.ts` 一致，对照 Her 的 `src/runtime/scene_provider_bridge.ts`，核对作用域、一次性凭证与事件 ID。改动地理数据时也要同步三份 `assets/cities.json`。

联调使用三个本地包和庄颜导出的合成数据，按 Her 仓库的 `docs/interaction-acceptance.md` 同时传入 `--selfie` 和 `--gateway`。这些检查无需个人配置、真实头像或模型密钥。实际部署和收费模型体验另行配置。

## 从一次使用出发

| 用户操作 | 预期体验 | 负责方 |
| --- | --- | --- |
| 选 INTJ | 看到 ENFP 的推荐和一句相处示例。可接受或手选其他类型 | 庄颜查原有配对表，用选中类型的作者资料起草角色 |
| 希望难过时先得到安慰 | 后续本人私聊优先照顾这一偏好，当前明确要求优先 | 庄颜保存已确认的偏好，Agent 根据本轮对话组织回应 |
| “你好，介绍一下自己” | 能接着聊的一两句。无需听人格分析、服务承诺或能力清单 | 庄颜提供人物素材，Her 提供已有现场，Agent 组织回复 |
| “去前滩太古里逛逛吧” | 刚计划时还没到。正常经过一段时间后再问，生活有进展 | Her 负责时间、城市、场所与活动 |
| “试试那件橘色风衣，拍给我看看” | 先试穿，有镜子时拍到同一件衣服。无需执行外部脚本 | Her 先提交现场，Stella 根据现场和头像构图、生图，通过宿主回图 |
| “近一点”“还给店员，出去再拍一张” | 前一张改变景别，后一张随地点和穿着切换 | 每次从现有事实取景，按当前请求决定构图 |
| “买了吗？” | 只有试穿就不编造付款。有购买记录才谈结果 | Her 提供已记录的生活事实 |

## 三个项目各自负责什么

| 项目 | 负责的状态与操作 | 联动方式 |
| --- | --- | --- |
| 庄颜 | 访谈、建档、长期变化、五项可选交互偏好 | 同步人物档案与已确认的偏好，发送建档事件，接收 Her 的长期变化补丁 |
| Her | 维护当前活动、历史事件与行程 | 在 `SceneProvider v2` 统一问答和当前拍摄，按运行 ID 绑定转场。v1 只读 |
| Stella-Selfie | 独立注册 `stella_selfie`，核验私聊和头像，构图并通过宿主回图 | 创建工具实例时查找同一进程内匹配 Agent 与工作区的提供者，未找到时仅支持指定布景创作 |

## 联调次序

1. 建档后检查 Her 首景和偏好注入，确认访谈对话没有被记成生活事件。测试样本中的零至两项偏好只是部分组合。
2. 从空时间线开始，分别验证先问后拍、首句自拍和同轮问拍。用合成时钟核对购物、试穿、归还、离店和旅行，检查明暗切换、上一张回看、历史重绘、创作及独立拍摄。
3. 调换插件加载顺序，检查工具只注册一次、转场失败后停止拍摄、凭证不可复用、图片由宿主投递一次。工程检查使用模拟模型。真实体验需另行确认授权、费用和投递范围。

沿用现有授权和地点校验。行程使用离线目录和估算时间。用户偏好不授予主动联系或付费权限。不同插件分别记录结果，任何一步失败都不能宣称整条流程成功。
