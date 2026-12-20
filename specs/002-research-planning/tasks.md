# SPEC-002 · 实施任务

[需求](spec.md) · [设计](plan.md) · [验证矩阵](quickstart.md) · [审查](analysis.md)

2026-12-20 已完成离线实施及交付检查。勾选仅表示离线范围通过，真实通道准入和联网评测仍未完成。每行前置是直接依赖，按编号顺序即可执行。路径从仓库根目录起算，同一行可省略重复前缀。先编写对应失败用例，再实现并记录通过证据。每项包含同目录测试或矩阵指定的验收。先完成离线部分，真实模型不进入默认 CI。

## 本轮范围

本轮以 Phase 0.6 [交接要求](../../docs/development/phase-0.6.md)为准，使用临时 SQLite 库与受控替身。实际路径如下。

- T002 至 T004 的结构与金额逻辑在 `packages/planning/src/{contracts,money,runtime,state}.ts`。授权阻断和版本状态有独立表驱动测试，报价复查及状态转换在事务中执行。
- T005 的迁移测试位于 `tests/planning/migration.test.ts`。T006 至 T011 共用 `packages/database/src/planning/{storage,commands,service}.ts`，分别处理快照与失效、写入与回执、派发与事件。T010 验证本地双连接竞争，真实通道的许可仍属于后续工作。
- T011、T012 已在临时库核对多调用归属、证据冲突、更正、超时、停机恢复与补账。E1 至 E5 仅有合成样例，真实模型质量仍待评测。
- T013 已使用锁定 SDK 和平台二进制，在独立回环网络执行六组探针。结果表明预算中止不能独自阻断重试，详见[验证记录](quickstart.md)。
- T014 与 T015 已完成离线适配、一次性 SDK 查询、转发前复查、本地调度和退出恢复。补充用例在 `tests/planning/local.test.ts` 和 `tests/planning/exit-after-claim.mjs`。生产未配置通过准入的计量与只读核对通道，默认禁止新生成。
- T016 至 T019 的九个接口、客户端、规划入口、预算、账目与版本编辑由 `tests/planning/{http,client}.test.ts` 和 `tests/e2e/planning.spec.ts` 覆盖。
- T020、T021 的预算、版本、内容与恢复回归使用临时库。两个连接分别控制预留、领取、事件、重启和只读核对。共 21 项研究规划浏览器测试，保留 21 项项目管理回归。
- T022 的 [16 项离线评测](quickstart.md#t022-行为基线)覆盖 E1 至 E5。T023 记录了[干净安装和回退](quickstart.md#t023-交付检查)、[缺陷复核](analysis.md#t023-交付复核)及 AC-01 至 AC-24 的实测依据。

## 领域与边界

- [x] T001 建立规划工作区边界
  - 前置 无。FR-01、FR-07、FR-09 / AC-01、AC-05、AC-11。
  - `packages/{planning,agent-runtime}/package.json`、`apps/web/package.json`、`eslint.config.mjs`、`tests/lint.test.mjs`、`apps/web/vite.config.ts`。
  - 固定 pnpm 依赖与锁文件，领域层导入 SDK、页面间接导入运行时的反例失败。现有合法导入通过。

- [x] T002 定义公开契约
  - 前置 T001。FR-01、FR-02、FR-06、FR-07、FR-11、FR-12、FR-13 / AC-01、AC-05、AC-06、AC-07、AC-21、AC-23。
  - `packages/planning/src/contracts.ts`、`tests/planning/contracts.test.ts`。
  - 先写 OpenAPI 和内容结构正反例，Zod 拒绝空白、未知字段、重复标识、错误归属、伪造费用和不匹配回执。

- [x] T003 实现精确计价规则
  - 前置 T001。FR-02、FR-03、FR-04、FR-05 / AC-02、AC-03、AC-04、AC-16、AC-17、AC-19、AC-23、AC-24。
  - `packages/planning/src/money.ts`、`packages/database/src/planning/commands.ts`。
  - 固定时钟覆盖失效边界和缺失配置。十进制分类汇总、单次取整、金额溢出、精确余额和两个计价模式逐一验证。

- [x] T004 定义状态转换
  - 前置 T002、T003。FR-01、FR-03、FR-05、FR-08、FR-09、FR-10、FR-12、FR-13、FR-14 / AC-10、AC-11、AC-12、AC-14、AC-15、AC-21、AC-22。
  - `packages/planning/src/{state,state.test}.ts`。
  - 用表驱动测试证明授权、生成与结算可独立推进。过期版本和异常费用不可绕过，改回原文仍需重新规划。

## 本地事务与项目联动

- [x] T005 建立增量迁移
  - 前置 T002。FR-03、FR-04、FR-05、FR-08、FR-09、FR-12、FR-14 / AC-04、AC-08、AC-11、AC-14、AC-15。
  - `packages/database/src/schema.ts`、`packages/database/drizzle/`、`tests/planning/migration.test.ts`。
  - 旧库与新库均成功打开，历史引用和回执保留，跨项目外键、活动请求唯一、金额约束及失败回退均有测试。

- [x] T006 实现快照和幂等回执
  - 前置 T004、T005。FR-01、FR-09、FR-10、FR-12、FR-13 / AC-01、AC-11、AC-13、AC-21。
  - `packages/database/src/planning/{storage,commands}.ts`。
  - 读快照一致，原键先于版本检查，同键异内容拒绝。模拟提交后断线、事务回滚和重启。

- [x] T007 保存、确认及版本历史
  - 前置 T006。FR-08、FR-11、FR-12、FR-13 / AC-07、AC-08、AC-09、AC-10、AC-13、AC-20、AC-21。
  - `packages/database/src/planning/commands.ts`。
  - 验证草稿 revision、原样保存、确认 CAS、旧键重放和历史不可改。已确认内容修改才升版，重新生成总升版。

- [x] T008 报价和一次授权
  - 前置 T006。FR-01、FR-02、FR-03、FR-04、FR-05、FR-09 / AC-01、AC-02、AC-03、AC-04、AC-09、AC-16、AC-17、AC-19、AC-23、AC-24。
  - `packages/database/src/planning/commands.ts`。
  - 预览只存报价，在同一事务中核对风险接受标志与文案版本、消费报价、记录授权并预留软上限金额。双窗口、双键竞争、过期和拒绝均无二次调用。

- [x] T009 联动项目保存、归档与计划变更
  - 前置 T007、T008。FR-01、FR-03、FR-04、FR-08、FR-12、FR-13、FR-14 / AC-03、AC-10、AC-14、AC-15、AC-21、AC-22。
  - `packages/database/src/write-project.ts`、`packages/database/src/planning/{storage,commands}.ts`。
  - 原写回执幂等。规范化输入变化使旧版只读，改名或调预算不清除确认。无效待发请求释放，已发请求继续核费。

- [x] T010 实现派发与撤销竞争
  - 前置 T008。FR-03、FR-04、FR-09、FR-10 / AC-04、AC-11、AC-16、AC-18。
  - `packages/database/src/planning/service.ts`。
  - 两连接竞争只允许一个领取者。领取前撤销释放，领取后不得重发。核对自身预留不重复扣减。

- [x] T011 原子接纳事件并核对费用
  - 前置 T009、T010。FR-04、FR-05、FR-07、FR-08、FR-09、FR-10、FR-14 / AC-02、AC-06、AC-10、AC-11、AC-12、AC-15、AC-16、AC-18、AC-19、AC-21、AC-23、AC-24。
  - `packages/database/src/planning/{service,charges}.ts`、`tests/planning/evidence.test.ts`。
  - 结果与费用两种顺序均测。过期、重复和冲突证据分别处理。迟到输出不升版，超额如实入账且不触发证据冲突，订阅补到账单不再扣预算。

## 运行与恢复

- [x] T012 定义 Provider 契约及替身
  - 前置 T004。FR-03、FR-06、FR-07、FR-09、FR-10 / AC-05、AC-06、AC-11、AC-12、AC-18、AC-23。
  - `packages/planning/src/runtime.ts`、`tests/planning/{provider,fixtures}.ts`。
  - 固定 E1 至 E5、时间、配置和事件身份。可模拟超时、崩溃、越权及补账。替身只能由隔离测试入口注入。

- [x] T013 验证 SDK 与受控出口
  - 前置 T012。FR-02、FR-03、FR-04、FR-05、FR-07 / AC-03、AC-06、AC-16、AC-19、AC-23。
  - `tests/planning/sdk-probe/`、`packages/agent-runtime/package.json`。
  - 核对候选 SDK 依赖与二进制。用无真实凭证的本地假上游观测内部多轮、结构提交、隐式重试与辅助访问。验证 SDK 美元预算、轮次限制、监控中断和超限中止，统计触发后新增派发。未通过的能力保持禁用，记录可重复的失败证据。

- [x] T014 实现 Local Provider 与 SDK 适配
  - 前置 T013。FR-02、FR-03、FR-06、FR-07、FR-09、FR-10 / AC-03、AC-05、AC-06、AC-11、AC-12、AC-19、AC-23。
  - `packages/agent-runtime/src/{index,claude}.ts`、`tests/planning/runtime.test.ts`。
  - 隔离实例。配置 maxBudgetUsd、maxTurns、超时与 AbortController，按许可执行，验证最终输出并持久化首次停止原因。禁止继承登录态、加载项目工具或降级。无可用配置时清晰拒绝，测试不得联网。

- [x] T015 启动派发和核对服务
  - 前置 T011、T012、T014。FR-03、FR-04、FR-05、FR-08、FR-09、FR-10、FR-14 / AC-04、AC-10、AC-11、AC-12、AC-15、AC-16、AC-18、AC-19、AC-23、AC-24。
  - `apps/web/src/server/{planning-worker,planning}.server.ts`、`apps/web/src/server.ts`、`tests/planning/restart.test.ts`。
  - 重启后只派发未领取且有效的请求。已领取者只核对。开发热重载与多进程不重复生成，关闭时保留未决事项。

## 接口和页面

- [x] T016 实现九个同源接口
  - 前置 T015。FR-01、FR-02、FR-03、FR-04、FR-05、FR-08、FR-09、FR-10、FR-11、FR-12、FR-13、FR-14 / AC-01、AC-03、AC-04、AC-08、AC-09、AC-11、AC-13、AC-15、AC-17、AC-21、AC-22、AC-23。
  - `apps/web/src/routes/api/projects/`、`apps/web/src/server/planning-http.server.ts`。
  - 逐操作对照 OpenAPI，验证来源、错误码、路径归属、正文限制、重放与脱敏，禁用响应缓存。无浏览器写入账单或发送运行时事件的接口。

- [x] T017 实现客户端和待核对恢复
  - 前置 T002。FR-01、FR-02、FR-03、FR-09、FR-10、FR-12 / AC-01、AC-03、AC-11、AC-13、AC-21。
  - `apps/web/src/features/planning/{api,pending}.ts`。
  - 严格解码，存储不可用时提示。授权结果未知先按 quoteId 查请求，禁止后台自动重放授权，详情失败只重读。切换项目不得混用。

- [x] T018 接入规划、账目与进度视图
  - 前置 T016、T017。FR-01、FR-02、FR-03、FR-04、FR-05、FR-09、FR-10、FR-14 / AC-01、AC-02、AC-03、AC-04、AC-11、AC-12、AC-14、AC-15、AC-16、AC-17、AC-18、AC-19、AC-23、AC-24。
  - `apps/web/src/routes/projects/$projectId_.planning.tsx`、`features/{projects,planning}/`。
  - 从项目详情进入。展示外发范围、软上限、在途超支风险及独立风险确认，分列实付、本次超额和项目缺口。确认或拒绝、撤销、刷新重试、费用异常及归档只读均可操作，窄屏和键盘可用。

- [x] T019 实现计划编辑、确认和历史视图
  - 前置 T018。FR-06、FR-07、FR-08、FR-11、FR-12、FR-13、FR-14 / AC-05、AC-06、AC-07、AC-08、AC-09、AC-10、AC-13、AC-20、AC-21、AC-22。
  - `apps/web/src/features/planning/{Editor,Confirm,History}.tsx`。
  - 增删任务、错误定位、离开保护、对照旧输入、版本冲突、重新生成和只读均有浏览器验证。无执行授权入口。

## 验收与交付

- [x] T020 回归计价与恢复
  - 前置 T019。FR-01、FR-02、FR-03、FR-04、FR-05、FR-09、FR-10 / AC-01、AC-02、AC-03、AC-04、AC-11、AC-12、AC-16、AC-17、AC-18、AC-19、AC-23、AC-24。
  - `tests/e2e/planning-budget.spec.ts`、`tests/planning/restart.test.ts`。
  - 使用临时文件库及双连接，注入丢回执、乱序和进程重启，记录阈值命中前后的请求数、占用、已用、超额和账单，覆盖等额停止、估算偏差及项目缺口。

- [x] T021 回归计划与项目联动
  - 前置 T019。FR-01、FR-03、FR-06、FR-07、FR-08、FR-11、FR-12、FR-13、FR-14 / AC-05、AC-06、AC-07、AC-08、AC-09、AC-10、AC-13、AC-14、AC-15、AC-20、AC-21、AC-22。
  - `tests/e2e/planning-version.spec.ts`、`tests/planning/content.test.ts`。
  - 双标签页和重启验证只读、迟到、确认及旧版恢复。核对模型调用、历史数量和未保存输入。复跑 SPEC-001。

- [x] T022 执行行为评测
  - 前置 T014、T015。FR-03、FR-05、FR-06、FR-07、FR-08、FR-09、FR-10 / AC-05、AC-06、AC-11、AC-12、AC-18、AC-19、AC-23、AC-24。
  - `tests/planning/evals/`、`specs/002-research-planning/quickstart.md`。
  - 建立 E1 至 E5 离线基线并保留失败样例。真实评测独立列证据、授权与费用，未执行时明确标注。

- [x] T023 交付检查
  - 前置 T020、T021、T022。FR-01、FR-03、FR-05、FR-07、FR-08、FR-09、FR-10、FR-12、FR-13、FR-14 / AC-01、AC-05、AC-06、AC-08、AC-11、AC-15、AC-19、AC-21、AC-22、AC-23、AC-24。
  - `README.md`、`specs/002-research-planning/{quickstart,analysis}.md`、`specs/product/roadmap.md`。
  - 干净安装后 pnpm verify，核查迁移、客户端产物、测试隔离、回退及 24 项证据。真实通道未通过时保留限制，禁止标记完整上线。
