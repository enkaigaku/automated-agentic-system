# ResearchOS 交付路线图

[产品愿景](vision.md) · [范围与验收](scope.md) · [项目宪法](../../.specify/memory/constitution.md)

## Phase 0 · 项目定义与治理

2026-12-14 建立规格基线。由[领域术语](glossary.md)统一业务概念，由 [ADR-001](../../docs/architecture/decisions/ADR-001-agent-runtime-abstraction.md)确定执行边界。下表的版本号表示交付顺序，实施进度见文末。产品版本与基础设施验证进度独立。

## Phase 0.6 · 验证闭环

在 SPEC-001 合并后、SPEC-002 实施前落地[开发验证与独立审查](../../docs/development/phase-0.6.md)。后续规格随实现补充验证场景、历史反例和正常对照。该阶段不改变产品版本与功能顺序。

## 产品交付顺序

| 版本 / Spec | 前置规格 | 可验收的用户成果 | 核心验证 |
| --- | --- | --- | --- |
| v0.1 / [001 项目管理](../001-project-management/spec.md) | Phase 0 | 创建、保存、重开和归档研究项目 | MVP-01，校验输入、预算与持久化 |
| v0.2 / 002 研究规划 | 001 | 授权规划费用，生成、编辑、确认研究计划 | MVP-02，Claude Agent SDK 结构化输出、版本授权与规划费用 |
| v0.3 / 003 研究执行 | 002 | 通过本地运行时按计划搜索、阅读和保存资料，查看进度并取消 | MVP-03，Agent Loop、工具权限、检查点、AC-03、AC-06 |
| v0.4 / 004 证据管理 | 003 | 从证据回到原文，识别重复采集和转载 | MVP-04，Hooks 事件关联、AC-04、AC-05 |
| v0.5 / 005 事实核查 | 004 | 逐条查看主张的支持材料、冲突与缺口 | MVP-05，核查子 Agent 识别不可比数据 |
| v0.6 / 006 报告生成 | 005 | 阅读带引用的报告，核对事实和推断，查看未解问题 | MVP-06，受限上下文下保留引用，完整复验 AC-01 至 AC-06 |
| v0.7 / 007 暂停与恢复 | 006 | 跨会话继续同一次研究，已提交的成果和支出保持一致 | SDK Session 可恢复与丢失两条路径 |
| v0.8 / 008 审批与预算管理 | 007 | 集中处理授权和额度调整，查看历史决定 | 重复审批、拒绝、过期授权、并发扣减 |
| v0.9 / 009 外部来源 | 008 | 通过 MCP 接入一个获准的数据源，查看来源与访问记录 | 授权撤销、服务中断和来源追踪 |
| v1.0 / 010 多 Agent 研究 | 009 | 规划、并行调研、核查和写作共同完成一次可恢复研究 | 子任务共享预算，单个任务失败可定位，复跑完整评测 |

**MVP 出口为 v0.6**。除逐项满足 MVP-01 至 MVP-06，还须通过[产品范围](scope.md)中的六个固定场景及质量门槛。后续版本沿用这些回归样例，并补充各自的失败路径。

## 贯穿各版本的工作

- 001 确认项目与预算语义。002 首次调用模型时同步实现授权、用量、事件、契约校验和离线测试替身，建立 Agent 评测基线。
- 003 明确运行时的事件和故障契约，验证本地执行。004 起使用同一套证据标识贯穿采集、核查与报告。
- 基础设施按本地执行、OCI 容器、Agent Substrate 概念验证、Kubernetes 部署评审推进。后两项由隔离、并发和运维需求触发，验证条件见 [ADR-001](../../docs/architecture/decisions/ADR-001-agent-runtime-abstraction.md)。

## SPEC-001 进度

2026-12-15，[项目管理](../001-project-management/spec.md)完成 Implement 和 Verify。[任务清单](../001-project-management/tasks.md)中的 T001 至 T026 已完成，12 项[离线验收](../001-project-management/quickstart.md#结果记录)通过。下一项为 SPEC-002 研究规划，先明确规划授权、预算和计划版本的验收条件。

严格 TypeScript 和 pnpm 工作区组织模块化单体。TanStack Start 统一承载 React 页面与 Server Routes，TanStack Router 负责导航，Vite 和 Nitro 构建本地 Node.js 应用。Drizzle ORM 通过 better-sqlite3 访问 SQLite。项目管理独立于 Agent Runtime。
