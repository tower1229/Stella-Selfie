# 分发与验证

先看仓库脚本如何选择发布目录，再核对[发布说明](https://docs.openclaw.ai/clawhub/publishing)和 [ClawHub CLI](https://docs.openclaw.ai/clawhub/cli)。

- Skill 使用 `clawhub skill publish <skill-dir>`。`openclaw skills` 管理目标 Agent 的技能。不要把批量 `clawhub sync` 当作本地验包。
- 外部原生插件需先核对[插件入口与清单](skills-and-plugins.md)。在 `package.json` 显式声明 `openclaw.compat.pluginApi` 和 `openclaw.build.openclawVersion`，分别依据支持范围和实际构建版本填写。用 `clawhub package publish <source> --family code-plugin --dry-run` 预览解析结果。预览不上传，但可能运行打包步骤，先检查来源与脚本。

## Stella Selfie

原生插件使用 `package.json` 的 `files` 与 `openclaw.extensions`。构建后用 `npm pack --offline --ignore-scripts --dry-run` 核对 `openclaw.plugin.json`、`dist/scripts/native.js`、相机依赖和城市目录。联动时还要核对 Her 随包的相机版本。

### 旧版 Skill 分发

从仓库根核对 `CONTRIBUTING.md`、`package.json` 和 `scripts/release-clawhub.mjs`。根据本次任务选择以下操作。

| 目的 | 方法与边界 |
| --- | --- |
| 只读审查 | 从 `scripts/skill-bundle.mjs` 的 `RUNTIME_FILES` 追踪到 `prepareSkillBundle`，对照 `.clawhubignore` 放行文件及运行时引用。检查 `tests/release-bundle.test.ts` 和 `tests/release-command.test.ts` 的断言。 |
| 离线验包 | 在可重建的工作区按顺序执行 `npm run build`、`npm test`、`npm run verify:bundle`。构建会替换 `dist/`。验证脚本在临时目录使用合成 Agent 和模拟 CLI。 |
| 只准备候选包 | `npm run release:clawhub -- --prepare-only` 运行测试、构建并写入 `out/clawhub-candidates/`。只检查本次输出，不上传，也不代表注册表扫描已通过。 |
| 核对安装或发布 | `sync:local` 会写入真实技能目录。省略 `--prepare-only` 会进入上传流程，缺少独立 CLI 时脚本可能通过 `npx` 下载并执行工具。仅在相应操作已获授权时继续。 |

### 检查实际产物

- 新增运行时模块或资源时同时核对编译输出、白名单、忽略规则和验包用例。候选 `bundle/` 必须包含根 `SKILL.md` 及其引用的指南、模板、数据和运行时代码。排除开发技能目录、私有头像、配置、源码测试和发布工具。核实候选 `package.json` 已移除脚本和开发依赖。
- 比对候选目录与同级 `manifest.json` 的文件集合、大小、SHA-256、版本和脚本输出的指纹。检查 `CHANGELOG.md` 中匹配版本的摘要、slug、目标账号和标签。这里的清单只供验包，上传路径是 `bundle/`。`--workdir` 指定工作目录，不能代替发布路径。
- 正式命令会重新构建候选包并直接上传。预检指纹无法自动约束下一次上传。若要求逐字节发布已审定候选，核对原候选未变及授权范围，使用受信 CLI 明确指定该目录。上传结果不确定时先查询已发布版本和扫描状态，避免重复提交。
