# 联合验收

每个仓库独立构建和测试。Stella 运行 `npm run build`、`npm test` 和 `npm run verify:bundle`。原生接口用 `node scripts/verify-plugin-runtime.mjs <OpenClaw绝对目录>` 验证。回环测试和付费图像模型的结果分开记录。

从 Her 开发仓库运行 `node scripts/interaction/run.mjs <本地安装包.tgz...>`。测试使用已构建的本地安装包、隔离安装、启动独立的 Gateway 和回环服务，结束后清理。可通过 `OPENCLAW_PACKAGE_ROOT` 选择主机包。核对每次图像请求的实际参数、生产者调用数、无额外批准、媒体返回和生活版本。

[旧版对话样本](scenarios.json) 只供历史比较。v4 取消预设行为、自动补景和问候。全新用例请按[取景流程](scene-and-photo.md)编写。
