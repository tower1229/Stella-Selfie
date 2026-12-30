# 分发与验证

先看仓库脚本如何选择发布目录，再核对[发布说明](https://docs.openclaw.ai/clawhub/publishing)和 [ClawHub CLI](https://docs.openclaw.ai/clawhub/cli)。

- Skill 使用 `clawhub skill publish <skill-dir>`。`openclaw skills` 管理目标 Agent 的技能。不要把批量 `clawhub sync` 当作本地验包。
- 外部原生插件需先核对[插件入口与清单](skills-and-plugins.md)。在 `package.json` 显式声明 `openclaw.compat.pluginApi` 和 `openclaw.build.openclawVersion`，分别依据支持范围和实际构建版本填写。用 `clawhub package publish <source> --family code-plugin --dry-run` 预览解析结果。预览不上传，但可能运行打包步骤，先检查来源与脚本。

## Stella Selfie

原生插件使用 `package.json` 的 `files` 与 `openclaw.extensions`。构建后用 `npm pack --offline --ignore-scripts --dry-run` 核对 `openclaw.plugin.json`、`dist/scripts/native.js`、相机依赖和城市目录。联调使用各自构建的 Her 与 Stella 插件包，按[联合开发说明](../../../../docs/tri-suite/README.md)验证自动发现和回图。

- 核对 `dist/scripts/scene-provider-protocol.js` 与 `dist/scripts/camera.js` 均已打包。排除开发技能目录、私有头像、配置和本地测试输出。
- 当前项目不再分发独立聊天 Skill。验包使用 [CONTRIBUTING.md](../../../../CONTRIBUTING.md) 中的原生插件检查。离线检查不代表真实安装或外部发布成功。`npm run sync:local-openclaw` 会修改本机安装，需另有授权。
