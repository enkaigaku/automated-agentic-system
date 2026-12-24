# 源码地图

工作区以 [pnpm-workspace.yaml](../../pnpm-workspace.yaml) 为准。在表中先找负责决定行为的模块，再从测试看边界。新增模块时链接其目录或 package.json，并同步[架构图](overview.md)与受影响的[时序](data-flow.md)。

| 工作区 | 从哪里读 | 谁验证它 |
| --- | --- | --- |
| [apps/web](../../apps/web/) | [页面路由](../../apps/web/src/routes/projects/)与[同源 API](../../apps/web/src/routes/api/)连接界面与服务端。[规划组装](../../apps/web/src/server/planning.server.ts)选择 Provider | [项目提交恢复](../../apps/web/src/features/projects/submission.test.ts)、[规划 HTTP](../../tests/planning/http.test.ts)、[浏览器验收](../../tests/e2e/) |
| [packages/projects](../../packages/projects/) | [字段](../../packages/projects/src/fields.ts)、[预算](../../packages/projects/src/budget.ts)和[契约](../../packages/projects/src/contracts.ts)定义输入及资料齐备条件。设定预算不授予支出权限 | [字段测试](../../packages/projects/src/fields.test.ts)、[预算样例](../../packages/projects/src/budget.test.ts) |
| [packages/planning](../../packages/planning/) | [状态](../../packages/planning/src/state.ts)、[费用](../../packages/planning/src/money.ts)、[运行时接口](../../packages/planning/src/runtime.ts)定义规则。领域代码不直接调用 SDK | [状态测试](../../packages/planning/src/state.test.ts)、[金额与契约](../../packages/planning/src/planning.test.ts) |
| [packages/database](../../packages/database/) | [打开与迁移](../../packages/database/src/open.ts)、[项目写入](../../packages/database/src/write-project.ts)、[规划服务](../../packages/database/src/planning/service.ts)和[计费](../../packages/database/src/planning/charges.ts)维护 SQLite 事实与回执 | [原子写入](../../packages/database/src/write-project.test.ts)、[用量证据](../../tests/planning/evidence.test.ts)、[重启恢复](../../tests/planning/restart.test.ts) |
| [packages/agent-runtime](../../packages/agent-runtime/) | [本地 Provider](../../packages/agent-runtime/src/index.ts)处理生成与停止，[Claude 适配](../../packages/agent-runtime/src/claude.ts)隔离 SDK 选项。不能自行授权或写账 | [合成通道](../../tests/planning/local.test.ts)、[运行时](../../tests/planning/runtime.test.ts) |

## 开发入口

[容器](../../compose.yaml)与[向导](../../scripts/development.mjs)统一环境。开发时[数据库入口](../../apps/web/src/server/database.server.ts)选择独立模拟目录，规划组装选择[模拟 Provider](../../packages/agent-runtime/src/mock.ts)。[凭证导入](../../scripts/provision.mjs)在独立 Linux 宿主运行。参阅[验收](../../specs/002b-cross-platform/quickstart.md)。

## 规划出口与记账

[配置](../../packages/agent-runtime/src/config.ts)在宿主读取密钥。[启动器](../../packages/agent-runtime/src/launcher.ts)只向[隔离进程](../../packages/agent-runtime/src/runner.mjs)传递规划输入及执行选项。[打包脚本](../../apps/web/scripts/copy-migrations.mjs)把运行文件放进服务端产物。应用源码只有运行时可启动子进程。

[受控出口](../../packages/agent-runtime/src/gateway.ts)校验请求并调用[计量解析](../../packages/agent-runtime/src/metering.ts)。[转发记录](../../packages/database/src/planning/transfers.ts)由规划服务写入。对照[隔离测试](../../tests/planning/isolated.test.ts)、[计量测试](../../tests/planning/gateway.test.ts)与[封存及恢复](../../tests/planning/transfers.test.ts)。

## 按问题定位

- 保存后页面为何仍提示核对？从[项目提交状态](../../apps/web/src/features/projects/submission.ts)到[请求处理](../../apps/web/src/server/project-http.server.ts)，比对[项目 OpenAPI](../../specs/001-project-management/contracts/projects.openapi.yaml)。
- 重启后会再发起生成吗？看[规划页面](../../apps/web/src/features/planning/PlanningPage.tsx)、[调度器](../../apps/web/src/server/planning-worker.server.ts)和[持久化命令](../../packages/database/src/planning/commands.ts)，对照[规划 OpenAPI](../../specs/002-research-planning/contracts/planning.openapi.yaml)。
- 谁决定结果能否保存？从[计划结构](../../specs/002-research-planning/contracts/plan-content.schema.json)和[规划契约](../../packages/planning/src/contracts.ts)追到[生命周期测试](../../tests/planning/lifecycle.test.ts)。

工程检查在 [verification](../../verification/) 和 [CI](../../.github/workflows/ci.yml)。生成的路由树由工具维护，修改路由时编辑源文件。

[离线核对入口](../../packages/database/src/reconcile.ts)只连接已有数据库。[证据校验](../../packages/database/src/planning/reconciliation.ts)复用同一封存结算逻辑，详见[操作条件](../onboarding/platforms.md#live-连接与费用核对)。

## 研究执行

[研究工作区](../../apps/web/src/features/research/)使用[共享契约](../../packages/planning/src/research.ts)。[同源入口](../../apps/web/src/server/research.server.ts)连接[应用服务](../../packages/database/src/research.ts)与[检索适配器](../../packages/agent-runtime/src/research.ts)。既有包边界保持不变。

[证据投影](../../packages/planning/src/evidence.ts)按采集路径合并展示，保留所有原始记录，出站链接不由宿主抓取。

[核查角色](../../packages/planning/src/checker.ts)只读取对应任务的证据，在本机对比统计口径，不向模型或检索服务转发原文。

[写作角色](../../packages/planning/src/report.ts)只使用任务证据和核查结果，报告在提交结束状态时尝试保存。只读请求发现超时或缺少报告时由页面临时生成，写作失败不阻止运行停止和记账。

[会话适配器](../../packages/agent-runtime/src/sessions.ts)按项目和运行核对最近事件。内存缓存只含标识，SQLite 保存可恢复业务状态。

[审批面板](../../apps/web/src/features/research/Approvals.tsx)通过研究服务处理待审记录。迁移 0005 保存项目预算调整的原版本、时间、前后金额与命令标识。

[Learn MCP](../../packages/agent-runtime/src/learn.ts)使用固定的只读文档搜索。外发前检查撤销状态，会话标识仅留在同一次检索的内存，响应按[读取限额](../../packages/agent-runtime/src/public-response.ts)解析。
