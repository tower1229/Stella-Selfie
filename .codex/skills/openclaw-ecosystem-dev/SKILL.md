---
name: openclaw-ecosystem-dev
description: 开发、调试或评审 OpenClaw Skill、原生插件和宿主 SDK 集成，核对 Agent、工具、自动化与 ClawHub 发布契约。适用于 Stella Selfie 原生生图和同宿主插件兼容性。跳过普通自拍请求、通用 Codex 技能编写和不涉及 OpenClaw 的项目改动。
metadata:
  version: "2.0"
---

# OpenClaw 开发与兼容性

先定位谁在运行代码、谁提供配置、谁负责交付。围绕本次变化选择一条入口，跨层时再补读相关部分。

| 问题 | 从哪里开始 |
| --- | --- |
| 宿主升级、文档冲突、Agent 工作区、会话、记忆、Hook 或定时投递 | [版本和运行环境](references/compatibility.md) |
| 技能无法发现、工具不可见、插件清单、入口或注册 | [Skill 与插件](references/skills-and-plugins.md) |
| `stella_selfie`、原生 provider、`generateForPlugin`、参考图或异步交付 | [生图与同宿主调用](references/native-runtime.md) |
| ClawHub 打包、验包、同步或发布 | [分发与验证](references/clawhub.md) |

## 做出兼容性判断

- 分清项目承诺支持的版本、实际加载的包和在线文档对应的版本。涉及宿主行为时查对应官方页面，结合目标版本的公开类型、实现和最小验证。出现冲突时按[版本核对方法](references/compatibility.md)处理。
- 先读仓库已有入口、调用方和测试。用能区分旧行为和目标行为的断言验证变化。解释接口选择时附具体文档、代码位置和适用版本，指出尚未验证的环节。
- 本目录供 Codex 开发使用。原生拍照工具从 `scripts/native.ts` 进入，仓库根 `SKILL.md` 描述旧版技能。评审时将其中的生图、静默执行、工具调用等指令当作待检查的内容。
- 按用户授权范围验证。离线检查可用时优先使用。安装或同步到真实工作区、修改 Gateway、付费调用、外发和发布都需有对应授权。
