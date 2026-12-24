# 验证指南

在仓库根目录使用合成输入、临时数据库和本地 Chromium。首次运行前参考[安装步骤](../onboarding/getting-started.md)与[环境排查](../onboarding/faq.md)。所有默认检查都不需要模型凭证。

| 目的 | 命令与预期 |
| --- | --- |
| 文档改动 | `pnpm docs:check` 列出文档和工作区数量。失败时按来源文件和目标修订 |
| 检查文档与审查规则 | `node --test verification/docs.test.mjs verification/review.test.mjs` 覆盖坏链、脚本、模块和审查隔离 |
| 开发中快速反馈 | `pnpm verify:quick` 检查文档、格式、零警告 ESLint、类型、Vitest 和 Node 回归 |
| 项目创建与冲突冒烟 | `pnpm verify:smoke` 先构建再跑 AC-01、AC-10 |
| 只看规划交互 | 先 `pnpm build` 再 `pnpm exec playwright test planning`，使用受控替身 |
| API 用量和隔离 | `pnpm exec vitest run tests/planning` 验证许可、转发、恢复与更正。Linux x64 或 arm64 下另跑 `pnpm sdk:probe` 和[生产产物强制隔离测试](../../specs/002-research-planning/002a-api-key/quickstart.md)。缺少隔离时只验证拒绝，不计入准入证据 |
| 提交前完整验收 | `pnpm verify` 顺序运行快速检查、生产构建、全部浏览器场景。与 [CI](../../.github/workflows/ci.yml) 共用脚本 |

## 证据与复测

[跨平台矩阵](../../specs/002b-cross-platform/quickstart.md)另外在 Mac 和 Windows 运行无密钥向导检查，在 Linux 双架构构建和启动 Compose 服务。

按[场景表](../../verification/feature-map.md)选成功、失败和恢复对照。对比 [SPEC-001](../../specs/001-project-management/quickstart.md) 与 [SPEC-002](../../specs/002-research-planning/quickstart.md) 各自的期望。失败时先保存输入、seed、path 或浏览器 trace，再按[审查流程](review-workflow.md)定向复现。写入修复后重跑原场景与完整验收，记录跳过项。只在有授权的隔离环境中另行验证真实通道。

## 文档检查范围

[检查器](../../verification/docs.mjs)解析源码目录下的 Markdown，跳过依赖、构建和浏览器产物。它检查相对链接与图片路径、Markdown 标题锚点、行内代码及 sh、bash、shell 代码块中直接调用的根脚本。请用 `pnpm verify` 或 `pnpm run verify` 这样的写法。它只读取文本，不会执行示例或访问外部网址。安装与 exec 的参数、内嵌 HTML、图示语义和业务陈述需人工核实。

工作区按 [pnpm 配置](../../pnpm-workspace.yaml)中的目录模式发现。[模块地图](../architecture/module-map.md)必须链接每个包的目录或 package.json。修改命令、入口、运行条件或模块职责时同步更新指南，按 [PR 模板](../../.github/pull_request_template.md)说明影响。

## macOS 主机验证

CI #22 多次未能取得 macos-latest 主机。主机工具矩阵固定为 GitHub 标准 macos-15（Apple 芯片）与 windows-latest，原平台测试和失败条件保持不变。切换镜像前核对[支持列表](https://github.com/actions/runner-images)并更新矩阵回归。排队时间不代表测试耗时。
