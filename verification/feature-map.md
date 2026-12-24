# SPEC-001 验证路径

交互定位采用可见名称和角色，断言对照[验收场景](../specs/001-project-management/spec.md)。使用合成研究内容和临时目录。每行均可用 pnpm exec playwright test -g 加编号单独运行，先构建生产产物。

| 场景 | 路径与操作 | 必须看到 |
| --- | --- | --- |
| AC-01 | / → 新建项目 → 填写名称、主题 → 创建项目 → 重启 → /projects | 原 URL 可打开，仅一条项目，三项缺失 |
| AC-03 | 创建后丢失回执 → 重试核对 | 原键只写入一次，读取失败不重建 |
| AC-06 | 编辑预算后保存，输入 0,005、50,00 | 前者 5 日元，后者保留原输入并提示分组错误 |
| AC-10 | 双窗口编辑 → 乙保存 → 甲刷新或恢复 → 按最新版重新编辑 | 旧请求不覆盖乙的预算，甲保留未提交输入 |
| AC-11 | 归档 → 重启 → 原地址 | 普通列表不可见，历史只读，引用保留 |

提交前覆盖全部 12 个 AC。快速真实冒烟使用 AC-01 与 AC-10，失败后查看 trace 中的操作、请求和页面快照。

# SPEC-002 验证路径

[验收矩阵](../specs/002-research-planning/quickstart.md)区分领域、数据库、运行时和浏览器证据。以下命令从仓库根目录执行，使用临时目录和合成事件。编号仅指本节所属规格。当前不需要模型凭证。

| 场景 | 命令 | 必须看到 |
| --- | --- | --- |
| AC-02、16、17、19、24 | `pnpm exec vitest run packages/planning` | 十进制分类汇总后一次取整，500 组余额与缺口守恒，固定种子 20261220 |
| AC-01、05、06、07、23 | `pnpm exec vitest run tests/planning/contracts.test.ts packages/planning` | OpenAPI 与真实服务回执一致，拒绝空白、重复标识、跨项目和金额矛盾 |
| AC-01、03、04、09、16 | `pnpm exec vitest run tests/planning/lifecycle.test.ts -t '报价\|撤销\|派发'` | 预览、拒绝、撤销先赢均零调用，派发先赢只调用一次，过期配置不能发出 |
| AC-08、10、13、14、15、20、21、22 | `pnpm exec vitest run tests/planning/lifecycle.test.ts -t '修订\|只读\|迟到\|回滚'` | 旧修订不可确认，改回原范围仍只读，迟到输出不升版但照常核费 |
| AC-11、12、18、19、23、24 | `pnpm exec vitest run tests/planning/lifecycle.test.ts` | 新连接只核对，重复用量与补账不二次抵扣，冲突账目阻止授权，首次停止原因保留 |
| AC-06、11、12、18、19 | `pnpm exec vitest run tests/planning/evidence.test.ts` | 重启后原证据去重，拒绝跨项目调用，只有关联原冲突的更正才调整账目 |
| AC-03、11、12、23 | `pnpm exec vitest run tests/planning/restart.test.ts` | 多个调度者只领取一次，失效未发则释放，在途停机后仅核对 |
| AC-05、06、23 | `pnpm exec vitest run tests/planning/runtime.test.ts` | 合成输入、越权拒绝、错误结果、汇率取整与 SDK 结构适配 |
| T014 本地适配 | `pnpm exec vitest run tests/planning/local.test.ts` | 非预期工具、错误结果不发布，等额或监控丢失后拒绝后续转发，正常对照产生一版 |
| T016、T017 | `pnpm exec vitest run tests/planning/http.test.ts tests/planning/client.test.ts` | 九个操作匹配 OpenAPI，拒绝跨源、伪造费用与过大载荷。暂存与回执按项目、原键核对 |
| T018、T019 | `pnpm build && pnpm exec playwright test planning.spec.ts` | 375px 和键盘、拒绝与撤销、授权前后断线、重生成、冲突、确认后分版、失效与归档只读 |
| T013 独立探针 | `pnpm sdk:probe` | Linux x64 加 Bubblewrap。独立回环中输出六条记录，预算和轮次均停止，监控失效后新增转发为零。未能隔离则不得标为 SDK 已验证 |
| T020 费用与恢复 | `pnpm build && pnpm exec playwright test planning-budget.spec.ts` | 61 预留、31 入账，双窗口竞争只接受一个请求，实付超额、项目缺口和订阅补账可分辨 |
| T021 内容与版本 | `pnpm exec vitest run tests/planning/content.test.ts`，构建后运行 `pnpm exec playwright test planning-version.spec.ts` | 非法成果不覆盖旧版，失败仍计 8 日元。回滚、原键恢复、双标签和归档后保持版本与费用一致 |
| T022 行为基线 | `pnpm exec vitest run tests/planning/evals --reporter=verbose` | E1 至 E5 合成对照、越权消息后拒绝成果、断线恢复及首次停止后新增转发为零 |
| 迁移与回退 | `pnpm exec vitest run tests/planning/migration.test.ts` | 旧库中断升级后能重试，重开仍保留项目回执和成果引用 |

本表随 SPEC-002 扩展。默认验收运行 `pnpm verify`。浏览器回归覆盖 SPEC-001 和 SPEC-002。只有测试进程可注入合成 Provider。运行时替身不证明真实模型的行为或实际账单。

# Phase 0.7 验证路径

[任务与演练](../docs/development/phase-0.7.md)使用临时源码副本与合成数据。

| 场景 | 操作 | 必须看到 |
| --- | --- | --- |
| O-AC-01 至 03 | 从 [README](../README.md) 进入入门路线，按角色选读并重启 | 项目标识不变，生产通道限制清晰 |
| O-AC-04 至 07 | 从时序与模块地图追到 SPEC-001 AC-06，按交接模板回填 | 能定位源码、测试、未决风险和授权范围 |
| O-AC-08、09 | `pnpm docs:check` 和 `node --test verification/docs.test.mjs verification/review.test.mjs` | 坏链、过期命令、漏列包可定位，正常样例通过，审查依据来自受信任提交 |
| O-AC-10 | 在干净副本运行[首次贡献](../docs/onboarding/first-contribution.md)后执行 `pnpm verify` | 故意写错的期望失败，修正后新增一例通过，完整验收无回归 |

# SPEC-002A 验证路径

[真实规划通道规格](../specs/002-research-planning/002a-api-key/spec.md)的[复现命令与准入记录](../specs/002-research-planning/002a-api-key/quickstart.md)。以下路径相对于 `tests/planning/`，与 SPEC-002 一起运行。

| 场景 | 操作 | 必须看到 |
| --- | --- | --- |
| AC-01 至 03 | `gateway.test.ts`、`http.test.ts`、`../e2e/planning.spec.ts` 使用假密钥和受控上游，分别模拟缺项、认证拒绝、报价过期和用户拒绝 | 无凭证泄漏、无订阅回退，未授权时零调用 |
| AC-04 至 06 | `isolated.test.ts`、`gateway.test.ts`、`evals/recovery.test.ts` 重放授权，注入有效计划、异常输出、监控失联和超额 | 一次规划，停止后零新增转发，输出与费用分开核验。强制隔离时按 [E5](../specs/002-research-planning/002a-api-key/t012.md#e5-停止机制准入评估) 检查首次中止、在途终局和重启后预留 |
| AC-07、08 | `migration.test.ts`、`transfers.test.ts` 断线后重启，分批补充并重放计量与账单 | 只查原请求，用量不全保留 61 日元。完整后抵扣 31，迟到账单及重复送达不重复扣减 |
| AC-09 | [T012 单次配置与实际进度](../specs/002-research-planning/002a-api-key/t012.md)，对照 [Agent 评测集合](../specs/002-research-planning/agent.md#评测集合-v1) | 默认离线。单独授权后的联网结果另列，不以合成样例宣称真实可用 |

## SPEC-002B 开发入口

[AC-01 至 AC-06](../specs/002b-cross-platform/quickstart.md)使用独立容器与临时主目录。[向导](platform.test.mjs)覆盖切换、权限、禁止降级。[模拟用例](../tests/planning/mock.test.ts)和[HTTP 演练](../scripts/smoke.mjs)检查风险确认、v1、结算和核对。生产构建仍需在支持隔离的宿主验证。

[Live 恢复 AC-L1 至 AC-L4](../specs/002b-cross-platform/live-recovery.md)覆盖[宿主环境](platform.test.mjs)、[匿名预检和连接错误](../tests/planning/network.test.ts)、[逐笔释放、补录和重复核对](../tests/planning/transfers.test.ts)与[页面处置提示](../tests/e2e/planning.spec.ts)。运行 `pnpm verify`，另在独立 Linux 用临时主目录、假密钥及失效代理验证禁用报价，与匿名预检通过的环境对照。禁止授权真实生成。

[SPEC-003 研究执行](../specs/003-research-execution/tasks.md) AC-01 至 AC-03。执行 pnpm exec vitest run tests/planning/research.test.ts 与 pnpm exec playwright test tests/e2e/research.spec.ts。重点核对绑定版本与授权、本地运行与检查点、可见进度与取消。

[SPEC-004 证据管理](../specs/004-evidence/tasks.md) AC-01 至 AC-03。执行 pnpm exec vitest run tests/planning/evidence-library.test.ts 与 pnpm exec playwright test tests/e2e/research.spec.ts。重点核对合并重复采集、识别转载、从项目回溯原文。

[SPEC-005 事实核查](../specs/005-fact-checking/tasks.md) AC-01 至 AC-03。执行 pnpm exec vitest run tests/planning/checker.test.ts 与 pnpm exec playwright test tests/e2e/research.spec.ts。重点核对绑定问题和原始来源、提取主张并比较口径、标明缺口。

[SPEC-006 报告生成](../specs/006-reports/tasks.md) AC-01 至 AC-03。执行 pnpm exec vitest run tests/planning/report.test.ts 与 pnpm exec playwright test tests/e2e/research.spec.ts。重点核对生成有界报告、保留报告历史、复验 MVP。

[SPEC-007 暂停与恢复](../specs/007-resume/tasks.md) AC-01 至 AC-03。执行 pnpm exec vitest run tests/planning/resume-run.test.ts 与 pnpm exec playwright test tests/e2e/research.spec.ts。重点核对持久化暂停、跨会话恢复、拒绝过期授权。

[SPEC-008 审批与预算管理](../specs/008-approvals/tasks.md) AC-01 至 AC-03。执行 pnpm exec vitest run tests/planning/approvals.test.ts 与 pnpm exec playwright test tests/e2e/research.spec.ts。重点核对先审后执行、集中展示决策、调整日元预算。

[SPEC-009 外部来源](../specs/009-external-sources/tasks.md) AC-01 至 AC-03。执行 pnpm exec vitest run tests/planning/external.test.ts 与 pnpm exec playwright test tests/e2e/research.spec.ts。重点核对仅访问约定服务、可撤销的访问、保留出处和失败记录。

[SPEC-010 多 Agent 研究](../specs/010-multi-agent/tasks.md) AC-01 至 AC-03。执行 pnpm exec vitest run tests/planning/team.test.ts 与 pnpm exec playwright test tests/e2e/research.spec.ts。重点核对角色与权限、并发共享预算、故障隔离与恢复。
