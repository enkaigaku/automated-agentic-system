# ResearchOS 交付路线图

[产品愿景](vision.md) · [范围与验收](scope.md) · [项目宪法](../../.specify/memory/constitution.md)

## Phase 0 · 项目定义与治理

2026-12-14 建立规格基线。由[领域术语](glossary.md)统一业务概念，由 [ADR-001](../../docs/architecture/decisions/ADR-001-agent-runtime-abstraction.md)确定执行边界。下表的版本号表示交付顺序，实施进度见文末。产品版本与基础设施验证进度独立。

## Phase 0.6 · 验证闭环

在 SPEC-001 合并后、SPEC-002 实施前落地[开发验证与独立审查](../../docs/development/phase-0.6.md)。后续规格随实现补充验证场景、历史反例和正常对照。该阶段不改变产品版本与功能顺序。

## Phase 0.7 · 新成员入职与知识维护

SPEC-002 合并后，通过[入门路线](../../docs/onboarding/README.md)串联产品、架构、首次贡献与验证。工作项和演练证据见 [Phase 0.7](../../docs/development/phase-0.7.md)。后续规格在同一 PR 维护受影响的指南。在进入 SPEC-003 前先用 SPEC-002A 补齐 v0.2 的真实规划通道。

## 产品交付顺序

| 版本 / Spec | 前置规格 | 可验收的用户成果 | 核心验证 |
| --- | --- | --- | --- |
| v0.1 / [001 项目管理](../001-project-management/spec.md) | Phase 0 | 创建、保存、重开和归档研究项目 | MVP-01，校验输入、预算与持久化 |
| v0.2 / [002 研究规划](../002-research-planning/spec.md) | 001 | 授权规划费用，生成、编辑、确认研究计划 | MVP-02，Claude Agent SDK 结构化输出、版本授权与规划费用 |
| v0.2 / [002A 真实规划通道](../002-research-planning/002a-api-key/spec.md) | 002 离线流程 | 配置 Anthropic API Key 后，在通过准入的通道逐次授权，生成并核对计划费用 | MVP-02，密钥隔离、转发控制、可核实用量、断线恢复与真实评测 |
| 工程 / [002B 跨平台开发](../002b-cross-platform/spec.md) | 002A | 统一开发容器、独立 Mock 与受控凭证导入 | 双架构、主机向导、离线额度演练与准入拒绝 |
| v0.3 / [003 研究执行](../003-research-execution/spec.md) | 002、002A、002B | 通过本地运行时按计划搜索、阅读和保存资料，查看进度并取消 | MVP-03，Agent Loop、工具权限、检查点、AC-03、AC-06 |
| v0.4 / [004 证据管理](../004-evidence/spec.md) | 003 | 从证据回到原文，识别重复采集和转载 | MVP-04，Hooks 事件关联、AC-04、AC-05 |
| v0.5 / [005 事实核查](../005-fact-checking/spec.md) | 004 | 逐条查看主张的支持材料、冲突与缺口 | MVP-05，核查子 Agent 识别不可比数据 |
| v0.6 / [006 报告生成](../006-reports/spec.md) | 005 | 阅读带引用的报告，核对事实和推断，查看未解问题 | MVP-06，受限上下文下保留引用，完整复验 AC-01 至 AC-06 |
| v0.7 / [007 暂停与恢复](../007-resume/spec.md) | 006 | 跨会话继续同一次研究，已提交的成果和支出保持一致 | SDK Session 可恢复与丢失两条路径 |
| v0.8 / [008 审批与预算管理](../008-approvals/spec.md) | 007 | 集中处理授权和额度调整，查看历史决定 | 重复审批、拒绝、过期授权、并发扣减 |
| v0.9 / [009 外部来源](../009-external-sources/spec.md) | 008 | 通过 MCP 接入一个获准的数据源，查看来源与访问记录 | 授权撤销、服务中断和来源追踪 |
| v1.0 / [010 多 Agent 研究](../010-multi-agent/spec.md) | 009 | 规划、并行调研、核查和写作共同完成一次可恢复研究 | 子任务共享预算，单个任务失败可定位，复跑完整评测 |

**MVP 出口为 v0.6**。除逐项满足 MVP-01 至 MVP-06，还须通过[产品范围](scope.md)中的六个固定场景及质量门槛。后续版本沿用这些回归样例，并补充各自的失败路径。

## 贯穿各版本的工作

- 001 确认项目与预算语义。002 首次调用模型时同步实现授权、用量、事件、契约校验和离线测试替身，建立 Agent 评测基线。
- 003 明确运行时的事件和故障契约，验证本地执行。004 起使用同一套证据标识贯穿采集、核查与报告。
- 基础设施按本地执行、OCI 容器、Agent Substrate 概念验证、Kubernetes 部署评审推进。后两项由隔离、并发和运维需求触发，验证条件见 [ADR-001](../../docs/architecture/decisions/ADR-001-agent-runtime-abstraction.md)。

## SPEC-001 进度

2026-12-15，[项目管理](../001-project-management/spec.md)完成 Implement 和 Verify。[任务清单](../001-project-management/tasks.md)中的 T001 至 T026 已完成，12 项[离线验收](../001-project-management/quickstart.md#结果记录)通过。

严格 TypeScript 和 pnpm 工作区组织模块化单体。TanStack Start 统一承载 React 页面与 Server Routes，TanStack Router 负责导航，Vite 和 Nitro 构建本地 Node.js 应用。Drizzle ORM 通过 better-sqlite3 访问 SQLite。项目管理独立于 Agent Runtime。

## SPEC-002 进度

2026-12-16，[研究规划](../002-research-planning/spec.md)完成 Specify 与 Clarify。每次生成前确认日元报价。订阅用量按锁定费率折算，实际账单单列。手动保存未确认草稿沿用同一版本，修改已确认内容或重新生成成功时保留旧版。研究主题、目标或范围变更后，旧计划只读，须重新报价并授权生成。

2026-12-18，完成[技术设计](../002-research-planning/plan.md)、[任务拆分](../002-research-planning/tasks.md)和[一致性审查](../002-research-planning/analysis.md)。尚未进入 Implement。同日按方案 B 修订单次规划预算，达到软上限即请求中止，保留在途超额记录。真实模型的认证、停止信号与结算能力仍须独立验证。

2026-12-20，同步 Phase 0.6 后进入 Implement。已在受控替身和临时数据库中验证报价、撤销、计划修订与确认、迟到结果和重复计量。已完成多调用费用归属与更正、离线恢复调度和六组隔离 SDK 探针。已接入九个同源接口和规划页面，支持逐次授权、费用核对、编辑确认和版本对照。已完成 AC-01 至 AC-24 的离线回归和 E1 至 E5 的合成样例评测，见[任务进度](../002-research-planning/tasks.md)和[验证记录](../002-research-planning/quickstart.md)。真实通道的出口控制、权威计费凭据与真实模型质量仍需独立验证。真实付费生成未启用，v0.2 尚未完整上线。

## SPEC-002A 进度

[真实规划通道](../002-research-planning/002a-api-key/spec.md)完成结算澄清及[实施前分析](../002-research-planning/002a-api-key/analysis.md)。产品通道只采用 Anthropic API Key，按可核实的完整用量与锁定价格抵扣预算，实际账单单列。原有 PR 审查方式保持不变。[T001 至 T011 离线实施与验收](../002-research-planning/002a-api-key/quickstart.md)已接入生产构建。[T012](../002-research-planning/002a-api-key/t012.md) 已完成 Sonnet 5.5 适配，E1 和 E2 各通过一次真实质量评测。[E5 真实停止评测](../002-research-planning/002a-api-key/t012.md#e5-真实停止评测)通过。2026-12-21，负责人通过[正式配置验收](../002-research-planning/002a-api-key/t012.md#正式配置验收)，本机启用 Sonnet 5.5，单次软上限 100 日元。每次生成单独授权，未配置的部署默认关闭。

## SPEC-002B 进度

[跨平台开发](../002b-cross-platform/spec.md)已接入容器、模拟模式和私有配置向导。[验收记录](../002b-cross-platform/quickstart.md)区分主机工具、原生隔离与真实账号准入。

## SPEC-003 进度

[研究执行](../003-research-execution/spec.md) · [验收场景](../003-research-execution/tasks.md)。确认当前计划后，在项目页选择「研究执行」。输入 HTTPS 出处、定位和摘录，再把每个任务的检索词改为能匹配标题或原文的关键词。用空格分开，匹配任一词即可。可改选维基百科，核对即将发出的检索词，再授权检索和读取，每任务一次，均为 0 日元。Mock 仅处理本地资料。最多 80 个任务、30 条本地摘录，全文不作为指令执行。刷新可核对记录，运行中可取消。

## SPEC-004 进度

[证据管理](../004-evidence/spec.md) · [验收场景](../004-evidence/tasks.md)。在运行下打开证据库。采集路径保留每个任务和事件。导入转载时标注原始网址，重复采集按同一位置、正文和去掉片段的 URL 合并。相互矛盾的出处不计入独立来源数。

## SPEC-005 进度

[事实核查](../005-fact-checking/spec.md) · [验收场景](../005-fact-checking/tasks.md)。打开「逐条核查」。核查器读取完整的中文百分比短句，例如「甲地区 2022 年独居老人占当地 65 岁及以上人口的 20%」。不同分母仅作限制，同年冲突停止趋势推算。未解析的自由文本可点回证据库复核，不自动确认为事实。

## SPEC-006 进度

[报告生成](../006-reports/spec.md) · [验收场景](../006-reports/tasks.md)。在已结束的研究记录中阅读报告或阶段报告，点击编号跳转证据。每个问题展示至多 8 条直接摘录和 3 条同口径变化。自由文本仅作引文，报告保留未解项。完成时保存报告，旧运行按本地规则只读生成。

## SPEC-007 进度

[暂停与恢复](../007-resume/spec.md) · [验收场景](../007-resume/tasks.md)。在运行中点「暂停运行」。下次打开同一项目可展开「继续研究」，核对剩余检索词后继续。暂停与恢复仅适用于免费检索。免费在途读取可能重试，已完成任务不重复。非零费率不允许暂停或继续，旧页面取消跨轮任务时需刷新。版本变化需重新确认。会话缓存可失效，业务从 SQLite 检查点恢复。

## SPEC-008 进度

[审批与预算管理](../008-approvals/spec.md) · [验收场景](../008-approvals/tasks.md)。在研究执行页可选择直接启动或先提交待审批，审批区显示原计划、工具、外发检索词及费用，15 分钟后过期。预算按整日元调整，调整时已有未结束研究须先处理。规划仍须在原页单独确认。

## SPEC-009 进度

[外部来源](../009-external-sources/spec.md) · [验收场景](../009-external-sources/tasks.md)。非 Mock 环境可选 Microsoft Learn，限 MCP 文档搜索。仅提交公开关键词，服务会收到这些词和连接信息。打开运行记录查看端点、任务和结果，执行中、暂停或中断后可撤销本轮访问。撤销不会收回已经发出的数据。

## SPEC-010 进度

[多 Agent 研究](../010-multi-agent/spec.md) · [验收场景](../010-multi-agent/tasks.md)。确认规划后可勾选双路并行。两个调研执行单元独立领取任务，调用前共用同一预算检查，完成后在本地核查与写作。运行记录显示实例。部分失败时可单独授权重试免费失败项，轮次达 10 后需重新申请。
