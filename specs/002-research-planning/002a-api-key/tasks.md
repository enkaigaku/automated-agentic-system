# SPEC-002A · 实施任务

[需求](spec.md) · [方案](plan.md) · [数据与接口](contracts.md) · [一致性分析](analysis.md) · [T012 评测记录](t012.md)

以下编号只属于 SPEC-002A，路径从仓库根目录起算。任务描述保留原计划路径，实际落点、反例和验证结果见[验收记录](quickstart.md)。T012 的真实评测与离线任务分别验收。

## 契约与记账

- [x] T001 定义计价方式和配置校验。前置无。FR-02、FR-03、FR-06，AC-01、AC-03、AC-08。
  - 修改 `packages/planning/src/{contracts,runtime,state}.ts`、`specs/002-research-planning/contracts/planning.openapi.yaml` 和 `tests/planning/contracts.test.ts`。增加 api_usage，建立共享结算依据映射。旧快照与回执严格解析通过，未知模式、类别重复、无效单价和不一致的汇率被拒。
- [x] T002 验证分类计价。前置 T001。FR-03、FR-04、FR-06，AC-03、AC-05、AC-08。
  - 在 `packages/planning/src/{money.ts,planning.test.ts}` 验证互斥类别、缓存拆分、缺项、精度、整数溢出与报价锁定。复用既有精确计算。61 预留、31 抵扣、错误逐笔取整 32 的对照通过。保持原有两种模式样例。
- [x] T003 持久化调用许可。前置 T001。FR-01、FR-04、FR-07，AC-02、AC-04、AC-07。
  - 修改 `packages/database/src/schema.ts`，生成并核对 `packages/database/drizzle/0003_*` 和元数据，扩充 `tests/planning/migration.test.ts`。从 0002 带历史、未决及更正记录的库升级，注入失败并恢复，验证外键、绑定唯一性及隔离备份。无明文密钥或原始报文。
- [x] T004 将逐笔许可与关闭状态放在同一事务边界。前置 T002、T003。FR-03、FR-04、FR-07，AC-03、AC-04、AC-05、AC-07。
  - 在 `packages/database/src/planning/{commands,service,transfers}.ts` 和 `packages/planning/src/runtime.ts` 区分观察进度与申请许可。用 `tests/planning/{lifecycle,restart}.test.ts` 竞争两连接、撤销、重复 ID、变更配置、预算下降与监控中断。一次授权只领取一次，关闭后新增转发为零。
- [x] T005 完结证据和费用更正。前置 T004。FR-05、FR-06、FR-07，AC-05、AC-06、AC-07、AC-08。
  - 在 `packages/database/src/planning/{charges,service,transfers}.ts` 核实完整集合及原绑定。扩充 `tests/planning/evidence.test.ts`。伪终局、漏一笔、跨项目及冲突不能解锁。使用 T001 共享映射处理结算与更正。账单先到、后到、重放和更正都不改变 API 预算，用量更正只替换原额。

## 受控运行与恢复

- [x] T006 配置和密钥边界。前置 T001。FR-01、FR-02、FR-03，AC-01、AC-02、AC-03。
  - 在 `packages/agent-runtime/src/config.ts` 和 `tests/planning/local.test.ts` 覆盖缺失、权限不当、过期、失败后禁用、换版和禁用时核对。预览零联网。用假密钥标记扫描配置快照、错误、日志及子进程环境。
- [x] T007 连接隔离实例与宿主。前置 T006。FR-01、FR-04、FR-05，AC-02、AC-04、AC-06。
  - 修改 `packages/agent-runtime/src/{claude,index,launcher}.ts`、`packages/agent-runtime/package.json` 和 `tests/planning/sdk-probe/`。验证锁定 SDK、CLI 和隔离启动文件能从生产构建定位。必要时同步锁文件。回环只持临时令牌。禁用直连、未许可工具和凭证继承。无隔离能力时禁用生成。变更模块边界须同步 `eslint.config.mjs` 与 `tests/lint.test.mjs`。
- [x] T008 控制转发和连续计量。前置 T004、T007。FR-01、FR-04、FR-06，AC-02、AC-04、AC-05、AC-08。
  - 在 `packages/agent-runtime/src/{gateway,metering}.ts` 实现受限请求和可信响应解析。用 `tests/planning/gateway.test.ts` 及 SDK 探针验证伪造目标、重定向、缓存计量、流式累积、非流式降级、响应截断与并发尝试。每次尝试有许可，停止后没有新转发，在途证据仍可接纳。
- [x] T009 连接终局和只读恢复。前置 T005、T008。FR-04、FR-05、FR-06、FR-07，AC-04、AC-05、AC-06、AC-07、AC-08。
  - 修改 `packages/agent-runtime/src/index.ts`、`apps/web/src/server/{planning,planning-worker}.server.ts` 和 `packages/database/src/planning/service.ts`。在 `tests/planning/{local,restart}.test.ts` 注入退出、丢回执、停用与轮换。正常完成主动核费，原查询退出不丢已持久证据。重启只核对原尝试，未知不重发，已停不升版。

## 交付与评测

- [x] T010 报价、账目和阻断提示。前置 T009。FR-01、FR-02、FR-03、FR-05、FR-06、FR-07，AC-01、AC-02、AC-03、AC-04、AC-06、AC-07、AC-08。
  - 修改 `apps/web/src/features/planning/{PlanningPage,Confirm,Ledger}.tsx` 与 `apps/web/src/server/planning-http.server.ts`。用 `tests/planning/http.test.ts` 和 `tests/e2e/planning*.spec.ts` 逐一验证脱敏原因、确认与拒绝、首版生成、历史、刷新和三种计费标签。实际账单缺失不得显示为零。
- [x] T011 离线交付复核。前置 T010。FR-01 至 FR-08，AC-01 至 AC-09 的离线部分。
  - 扩充 `tests/planning/evals/`、`verification/feature-map.md` 与本目录验收记录。同步 README、入门与 FAQ、架构图、源码地图、时序、部署配置和回退指南。检查干净安装、正式产物、默认无凭证、临时数据库和隔离假上游。运行 `pnpm docs:check`、`pnpm verify`、`pnpm sdk:probe`、`git diff --check` 和未跟踪文件检查。探针不可用时保留阻断，不能宣称真实通道通过。
- [x] T012 单独授权的真实评测与准入。前置 T011 及负责人针对具体样例、配置、外发内容、逐次软上限和超支风险的授权。FR-01、FR-02、FR-03、FR-04、FR-05、FR-06、FR-07、FR-08，AC-02、AC-04、AC-05、AC-07、AC-08、AC-09。
  - [E1 和 E2 各完成一次真实评测](t012.md#真实观测)，均通过质量复核。[E5 隔离评估](t012.md#e5-停止机制准入评估)通过。[E5 真实停止评测](t012.md#e5-真实停止评测)以临时 1 日元软上限触发中止，停止后零新增转发，结算 3 日元。负责人已通过[正式配置验收](t012.md#正式配置验收)，本机恢复 100 日元软上限，每次生成单独授权。
  - 在独立测试目录用合成输入进行受限试验。按 [Agent 评测](../agent.md#评测集合-v1) 在本目录记录脱敏结果，区分真实观测与注入故障。核实认证、计量归属、全程停止和恢复后再开放通过的配置。缺证据、用量不全、越权、质量不达标或未授权均保留未完成状态。不得拿用户项目试探。
