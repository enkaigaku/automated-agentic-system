# SPEC-002A · 配置与离线验收

[任务](tasks.md) · [契约](contracts.md) · [评测集合](../agent.md#评测集合-v1) · [故障排查](../../../docs/onboarding/faq.md)

## 当前范围

基线 `72dcfa5` 上的本地变更。T001 至 T011 采用临时项目库、合成资料、假密钥和受控响应。没有向真实模型发送请求，没有实际支出。[T012](t012.md) 已分别完成单独授权的 E1、E2 真实质量评测及 [E5 真实停止评测](t012.md#e5-真实停止评测)。临时 1 日元阈值仅用于 E5。[本机正式配置](t012.md#正式配置验收)已通过验收，使用 Sonnet 5.5 和 100 日元软上限，逐次授权。未提供有效配置时只能查看规划条件与历史、编辑适用草稿。不会使用 Claude 登录态、审查凭证或自动选择订阅。

## 从干净环境复现

在仓库根目录使用 Node.js 24、仓库锁定的 pnpm 和 Chromium。保持 `RESEARCH_OS_PLANNER_CONFIG` 未设置。常规安装见[入门](../../../docs/onboarding/getting-started.md)。本次另在空目录复制源码和锁文件，使用已填充的本机缓存执行 `pnpm install --frozen-lockfile --offline`，再用 `pnpm build` 检查生产打包。

```sh
pnpm docs:check
pnpm verify
git diff --check
git status --short --branch --untracked-files=all
```

完整验证含默认禁用与合成浏览器交互。若运行环境无法创建隔离命名空间，常规隔离用例只验证拒绝报价。以下两项必须在支持非特权用户与网络命名空间的 Linux x64 主机独立通过。需要 `/usr/bin/bwrap`、`/usr/lib`、`/usr/lib64` 和已构建的服务端产物。子进程使用空环境、临时工作区与回环网络，宿主的上游替身仅在测试注入。不得为通过检查去掉隔离。

```sh
pnpm sdk:probe
RESEARCH_REQUIRE_ISOLATION=yes RESEARCH_TEST_BUNDLE="$PWD/apps/web/.output/server/planner" pnpm exec vitest run tests/planning/isolated.test.ts
```

- [SDK 探针](../../../tests/planning/sdk-probe/)覆盖结构提交、多次调用、轮次、预算、监控丢失与重试。停止后 SDK 可能仍尝试调用，已停止后的实际转发数必须为零。
- [隔离集成](../../../tests/planning/isolated.test.ts)使用 SDK 0.3.352、打包的原生 CLI、合成模型响应和固定计划。核对一笔出站、生成 v1、普通输入 100、最终输出 20 和模拟抵扣 3 日元。断言转发正文不含项目 ID 或假密钥，概览不含假密钥。另有 [8 项 E5 隔离场景](t012.md#e5-停止机制准入评估)，逐帧观测中止、在途计量、断流保留预留和重启核对。
- [浏览器](../../../tests/e2e/planning.spec.ts)对正式默认入口验证阻断，对受控接口验证拒绝与确认。不同层的测试分开运行，浏览器没有连接外部模型。

## 部署与停用

1. 运行 `pnpm build` 后应同时部署整个 `apps/web/.output`。保留 `server/drizzle` 与 `server/planner` 内的 SDK、CLI、Zod、启动文件和执行权限。自 [002B](../../002b-cross-platform/spec.md) 起，安装与运行主机使用相同架构的 Linux x64 或 arm64。ARM64 不依赖 /usr/lib64。通过 `pnpm start` 启动本机服务。未配置时无需 Bubblewrap。
2. 服务端变量 `RESEARCH_OS_PLANNER_CONFIG` 仅保存 JSON 配置的绝对路径。配置与单行密钥分别放在工作区外、服务用户独占的目录中，文件归该用户所有，权限 0600，禁用符号链接。禁止把密钥写入仓库、命令行、公开环境变量、报价来源、截图或日志。宿主只向固定的 Anthropic Messages HTTPS 地址添加密钥，禁止重定向。
3. [配置解析器](../../../packages/agent-runtime/src/config.ts)接受下列四个字段和 002B 新增的 arch。正式配置应填写 x64 或 arm64，省略时只允许原 x64 环境。下例仅供检查结构，采用[合成费率](../../../tests/planning/api-profile.ts)，不可用于真实计费。测试专用的 `isolated-evaluation` 要求显式注入评测传输，正常启动仍拒绝生成。自动化测试只注入模拟上游。独立真实评测须逐次授权。正式服务使用通过验收的配置及内置 Anthropic 传输，每次生成仍需在用户确认后派发。只有负责人在 T012 验收特定模型、账号、费率及运行环境后才可将相应私有配置声明为 `validated`。这是部署方声明，服务无法自动判断真实评测是否已通过。

```json
{
  "approval": "isolated-evaluation",
  "sdk": "0.3.352",
  "keyFile": "/private/example/fixture-only",
  "profile": {
    "mode": "api_usage",
    "model": "test-model-001",
    "configVersion": "1",
    "currency": "USD",
    "rates": [
      {"category":"input","unitSize":1000000,"quotedUnits":4000,"unitPrice":"100"},
      {"category":"output","unitSize":1000000,"quotedUnits":5,"unitPrice":"200"},
      {"category":"cache_read","unitSize":1000000,"quotedUnits":0,"unitPrice":"100"},
      {"category":"cache_write_5m","unitSize":1000000,"quotedUnits":0,"unitPrice":"100"},
      {"category":"cache_write_1h","unitSize":1000000,"quotedUnits":0,"unitPrice":"100"}
    ],
    "rateSource": "合成",
    "fxJpyPerUnit": "150",
    "jpyPerUsd": "150",
    "fxSource": "测试",
    "fxAsOf": "2026-01-01T00:00:00.000Z",
    "validUntil": "2099-01-01T00:00:00.000Z"
  }
}
```

4. 指定固定模型和标准档，确认全程覆盖五类单价。两项汇率须相同，有效期取单价与汇率有效期的交集。预检只读配置并启动无网络的隔离自检。预览不会验证 API 账号或扣费。报价按各类预计数量合计，控制值为日元软上限，在途费用仍可能超支。领取后最多 90 秒、3 轮，每笔输出最多 32,000 token。宿主要求标准计费档，移除 SDK 环境提醒，禁止额外工具。只发送预览中的主题、目标、范围以及系统提示和结构要求。
5. 服务启动时读取配置。轮换或停用前停止新授权和派发，保留在途计量。修改文件或取消环境变量后重启全部服务进程。密钥或配置变化会改变公开版本标识，使旧报价失效。认证拒绝会停用当前进程的通道，排查后再重启。核对只读本地原绑定的记录，不用新账号重发或改价。
6. 升级前按[备份步骤](../../../README.md#升级与回退)停机并核对整个数据目录的副本。0003 写入新模式后不能让旧版读取新库。回退仅在隔离的升级前副本验证。保留新库、所有预留与未决证据，避免从备份重复派发。

## 反例和正常对照

| 任务 | 复现及结果 |
| --- | --- |
| T001、T002 | [契约](../../../tests/planning/contracts.test.ts)初始拒绝新模式。现在旧模式回读正常，新模式拒绝缺项、重复分类与汇率矛盾。[金额](../../../packages/planning/src/planning.test.ts)合计后取整为 31 日元，逐笔取整误得 32。 |
| T003 | [升级](../../../tests/planning/migration.test.ts)初始缺少转发表。现从带 v1、未决请求、用量更正的 0002 数据升级。注入 SQL 错误后可重试，验证绑定唯一性、外键及旧备份。 |
| T004、T005、T009 | [许可与恢复](../../../tests/planning/transfers.test.ts)原先无法核清两次转发。用量迟到前保留 61 日元，完整后抵扣 31。账单更正只改展示，用量更正为 15 后不重复抵扣。注入封存事务失败，再开连接停用通道并核对两次，保留 v1，只生成一次。 |
| T006 至 T008 | [出口](../../../tests/planning/gateway.test.ts)验证配置权限、轮换、认证拒绝、并行、响应截断及缓存明细。外部图片请求原可通过，现发送前拒绝。[模块边界](../../../tests/lint.test.mjs)限制子进程启动位置。 |
| T009、T011 | [E3、E5](../../../tests/planning/evals/recovery.test.ts)原来 SDK 估算超限仍可发布，SDK 预算中止会留在未知。现两种均停止且不生成版本，实际模拟用量只结 2 日元。超限在途样例预留 61、抵扣 67、超额 6。 |
| T010 | [HTTP](../../../tests/planning/http.test.ts)直接报价同样受限，响应不回显私有路径。浏览器原缺 API 计价文案，现确认与账目区分 API 成本、历史订阅和账单，缺失账单为“未提供”。 |

## 验收结果

本地基线 `72dcfa5` 加本次工作区变更，Node.js 24.22.3、pnpm 11.25.0，Linux x64。以下均使用离线资料。

| 检查 | 实测 |
| --- | --- |
| 干净安装与构建 | 锁文件安装复用缓存，下载 0，生产构建通过 |
| `pnpm docs:check` | 49 份 Markdown、5 个工作区模块通过 |
| `pnpm verify` | 格式、ESLint、类型检查通过。Vitest 179 项、Node 21 项、生产构建和 Chromium 43 项通过 |
| 独立隔离验证 | 普通沙箱不能创建嵌套命名空间。在支持 Bubblewrap 的环境单独运行 `pnpm sdk:probe` 六组通过，并强制运行生产产物隔离用例通过 |
| 差异与文件范围 | `git diff --check` 通过，复核新增文件清单，未纳入本地数据库、密钥或构建产物 |

## 补充实测

- 用上文示例从工作区外加载配置，独立启动生产服务，禁止出站连接。读取临时项目规划提示仅限隔离评测，直接请求报价返回 503。无预留或外连尝试，日志与响应不含私有路径。把配置放进服务工作目录时，预检拒绝该路径。
- AC-05 另用临时库手动复核。沿用合成费率，报价输入 4000、其余为零，得到 60 日元软上限。初始预算 65 日元。分别模拟估算从 45 升至 60 和 67，随后申请重试并补回普通输入 4401、其余为零的在途用量，再返回有效计划并核对一次。两次均拒绝新许可，结果已停止，版本数 0，按用量结算 67 日元，本次超额 7 日元，项目缺口 2 日元。

- AC-05、07、08 的[网关回归](../../../tests/planning/gateway.test.ts)用合成上游返回 HTTP 429 且不提供用量。重开 SQLite 并手动核对后只有一次转发，预留 61 日元，已结算总额 0，单笔费用仍未知。即使可用余额足够，新授权也被拒绝。另一用例在非流式终局收到输入 4,001、输出 3，按合成价格取整达到 61 日元，保留该次凭据并拒绝再次转发。

## 实施落点

- 结算依据与配置共用[领域契约](../../../packages/planning/src/contracts.ts)，沿用原精确金额与状态函数。授权和核对复用现有 HTTP 接口与按项目调度器。许可、封存及重放放在[服务事务](../../../packages/database/src/planning/service.ts)，避免把数据库写入交给 SDK。
- 原 SDK 选项和探针保持兼容。新增[隔离入口](../../../packages/agent-runtime/src/runner.mjs)和生产产物测试。第一次构建后重跑 Vitest 曾误收集 Zod 随包附带的 196 个测试文件。[打包脚本](../../../apps/web/scripts/copy-migrations.mjs)现在只在复制 Zod 时略过其源码目录，产物测试断言该目录不存在。未改变测试发现范围。
- 对照 Phase 0.6 和 Phase 0.7，当前差异在本地匹配 REL-002 至 REL-006。每次推送后都需核对最新提交的 CI、Claude 报告与文档维护意见。

## 限制与后续复验

服务在初始化已配置通道时同步运行一次隔离自检，子进程超时设为 8 秒。自检失败时保留查看和编辑能力。流式响应在收到计量帧时检查累计用量，非流式响应到达终局后才有用量可核对。软上限可以阻断后续转发，已发生的费用仍需结算。

普通接口无法保证补回丢失的终局。调用许可一旦提交就视作可能已发出。即使认证失败或断流，只要无法核清全部用量，就会保留预留并阻止新增调用，可能长期无法解除。当前没有自动同步实付账单的服务。后续真实复验沿用 T012 流程，单独确认样例、配置、外发内容、每次软上限及超支风险，再记录真实认证、质量、成本和停止恢复证据。不得使用用户项目试探。
