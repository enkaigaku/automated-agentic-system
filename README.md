# ResearchOS

ResearchOS 在本机管理研究项目与研究计划，并可[从已确认计划开展研究](docs/onboarding/research.md)。填写项目名称和研究主题即可保存草稿，研究目标、范围和日元预算可稍后补充。

**SPEC-002A 已接入隔离的 API Key 规划通道，默认关闭。** [T012](specs/002-research-planning/002a-api-key/t012.md#正式配置验收) 已在验收环境启用 Sonnet 5.5，单次软上限 100 日元。新部署需另外配置。未启用时可以查看规划条件和预算，编辑、确认和回看已有计划。查看[配置、离线演练与回退](specs/002-research-planning/002a-api-key/quickstart.md)。生成前需逐次确认费用和在途超支风险。项目按完整用量和锁定价格抵扣预算，实际账单单列。

检索默认仅处理本地摘录。改选维基百科并确认后，服务端会将任务检索词发送到指定语言站点。请先检查外发内容。

## 从这里开始

**[新成员入门](docs/onboarding/README.md)** 按角色选择阅读路线。第一次运行可直接跟着[本地练习](docs/onboarding/getting-started.md)在独立目录创建项目，重启后检查规划条件。

| 我想了解 | 从哪里看 |
| --- | --- |
| 产品解决什么问题，接下来做什么 | [愿景](specs/product/vision.md) · [边界](specs/product/scope.md) · [路线图与交付进度](specs/product/roadmap.md) |
| 一个操作经过哪些模块 | [架构](docs/architecture/overview.md) · [源码地图](docs/architecture/module-map.md) · [请求时序](docs/architecture/data-flow.md) |
| 如何修改和验证 | [贡献指南](CONTRIBUTING.md) · [SDD](docs/development/sdd-workflow.md) · [测试](docs/development/testing.md) · [AI 协作](docs/development/ai-collaboration.md) |
| 如何处理故障或交接数据 | [常见问题](docs/onboarding/faq.md) · [升级与回退](#升级与回退) |

## 跨平台开发

Mac、Windows WSL2 与 Linux 从[Dev Container 和 Compose 指南](docs/onboarding/platforms.md)开始。开发环境默认 Offline。安装依赖后运行 `pnpm run setup mock`、`pnpm dev` 即可在独立模拟库演练规划。回到常规开发时运行 `pnpm run setup offline` 并重启。真实通道仅由独立 Linux 生产入口加载。

## 本地启动

使用 Node.js 24 和 pnpm 11。首次安装需要获取依赖，包括与本机匹配的 better-sqlite3 原生模块。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

打开终端输出的本机地址，进入 `/projects`。运行生产版本时依次执行 `pnpm build` 和 `pnpm start`。原生服务仅监听 `127.0.0.1`，Compose 仅向宿主回环地址发布端口，开发和生产服务分开启动。

项目保存在 `~/.research-os/projects.sqlite`。可在启动前设置环境变量 `RESEARCH_OS_DATA_DIR` 指向其他绝对目录。首次启动会自动迁移。使用同一个目录即可在重启后继续研究。

- 项目预算默认留空，可输入 1 至 999,999,999 日元的整数，支持全角数字和三位逗号分组。
- 保存时遇到“提交结果待核对”，请在原标签页点击“重试核对”。浏览器允许暂存时，刷新后仍可用原请求核对。
- 多窗口修改发生冲突时，先对照最新资料和本地输入，再从最新版重新编辑。已归档项目可从归档列表或原链接只读打开。

## 研究规划

从项目详情进入「研究规划」，或访问 `/projects/<projectId>/planning`。报价时只把研究主题、目标和范围列为待发送资料。预览或拒绝报价不产生费用。每次授权须明确接受在途费用可能超出单次报价和项目预算。达到日元软上限时停止后续派发，已经发出的调用仍可能计费。新通道按 API 用量成本结算，旧订阅记录按原费率折算。实际账单单独显示。

- 授权后断线时，先在原标签页「核对提交结果」。未找到原请求时，再次确认可能首次送达这份授权。结果或费用未知时使用「核对原请求」，核对不会启动新的生成。
- 反复保存同一草稿只更新当前版本。确认后保存实质修改或重新生成成功会创建新草稿。确认计划不会启动研究。更改研究主题、目标或范围会使旧版失效，改回原文也需要重新规划。
- 在临时数据库查看完整交互可运行 `pnpm build` 和 `pnpm exec playwright test planning`。测试进程使用合成数据，无需配置模型凭证。

## 升级与回退

首次用新版打开数据目录前，停止所有使用该目录的进程，将整个目录复制到独立位置并核对校验值。新版自动应用 0001 至 0004 迁移。迁移失败时保留原库并停止写入。回退前关闭新授权与派发，保留含预留、未决请求和账单的新库。只在隔离的升级前备份副本上验证旧版。未完成对账前不得将旧库用于新支出。见[迁移及恢复约束](specs/002-research-planning/data-model.md)。

## 验证

提交前在仓库根目录运行 `pnpm verify`，与 GitHub CI 使用相同的检查顺序。浏览器验收使用临时数据库。首次运行前可用 `pnpm exec playwright install chromium` 安装浏览器，也可通过 `CHROMIUM_PATH` 选择已安装的 Chromium。详见[项目管理验收](specs/001-project-management/quickstart.md)和[规划验收与行为评测](specs/002-research-planning/quickstart.md)。

| 命令 | 作用 |
| --- | --- |
| `pnpm format:check` / `pnpm format` | 检查格式或用 Prettier 写回文件 |
| `pnpm lint` / `pnpm lint:fix` | 运行 ESLint 或应用可自动修复的规则。任何警告都会使检查失败 |
| `pnpm docs:check` | 检查本地文档链接、标题锚点、根脚本及模块地图 |
| `pnpm verify:quick` | 文档、格式、ESLint、类型、单元、集成、属性、差分及规则测试 |
| `pnpm verify:smoke` | 生产构建后运行 AC-01 和 AC-10 浏览器冒烟 |
| `pnpm sdk:probe` | 在支持 Bubblewrap 的 Linux x64 环境内验证锁定 SDK 与模拟上游。隔离不可用时停止 |
| `pnpm verify` | 依次检查文档、格式、ESLint、类型、测试、生产构建和浏览器场景。首个失败会中止后续步骤 |

[ESLint 配置](eslint.config.mjs)检查 TypeScript 类型、Promise、React Hooks、TanStack Router 和模块依赖。[Prettier 排除清单](.prettierignore)保留文档、契约样例和生成文件的原始布局。

[产品路线图](specs/product/roadmap.md) · [项目管理规格](specs/001-project-management/spec.md) · [技术设计](specs/001-project-management/plan.md) · [实施任务](specs/001-project-management/tasks.md) · [PR 审查流程](docs/development/review-workflow.md)

正式通道连接失败或费用一直待核对时，见[连接与费用核对](docs/onboarding/platforms.md#live-连接与费用核对)。
