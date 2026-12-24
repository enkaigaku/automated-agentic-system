# 第一次接手 ResearchOS

先看[产品愿景](../../specs/product/vision.md)和[路线图末尾的交付进度](../../specs/product/roadmap.md#spec-002a-进度)。当前可以在本机管理项目和已有计划。[SPEC-002A](../../specs/002-research-planning/002a-api-key/spec.md)已在通过验收的本机环境启用 API Key 规划通道，每次生成仍需确认报价。未配置时默认关闭。先看[合成演练与准入](../../specs/002-research-planning/002a-api-key/quickstart.md)，本地试用无需密钥。确认计划后可前往[研究执行](research.md)。术语不清时查[领域词汇](../../specs/product/glossary.md)。

在 Mac、Windows 或 Linux 上开发时先看[开发容器、Mock 与 Live](platforms.md)。[002B 验收记录](../../specs/002b-cross-platform/quickstart.md)列出实际验证边界。

## 按角色选择路线

| 角色 | 读什么 | 完成后试着回答 |
| --- | --- | --- |
| 产品与设计 | [产品范围](../../specs/product/scope.md) → [项目管理](../../specs/001-project-management/spec.md) → [规划](../../specs/002-research-planning/spec.md) | 保存草稿、允许规划、确认计划各需要哪些条件？ |
| 前端 | [本地练习](getting-started.md) → [源码地图](../architecture/module-map.md) → [请求时序](../architecture/data-flow.md) | 刷新后为何要保留原请求和编辑基准？ |
| 后端与数据 | [架构](../architecture/overview.md) → [规划数据模型](../../specs/002-research-planning/data-model.md) → [时序](../architecture/data-flow.md) | 断线后如何避免重复写入或二次扣费？ |
| Agent 与模型 | [运行时决策](../architecture/decisions/ADR-001-agent-runtime-abstraction.md) → [Agent 契约](../../specs/002-research-planning/agent.md) → [评测](../../specs/002-research-planning/quickstart.md) | 为什么离线通过后仍不能开放生成？ |
| 测试与审查 | [场景表](../../verification/feature-map.md) → [测试指南](../development/testing.md) → [审查流程](../development/review-workflow.md) | 如何把反例、正常对照和报告关联到同一提交？ |
| 运维与维护者 | [本地练习](getting-started.md) → [升级与回退](../../README.md#升级与回退) → [常见问题](faq.md) | 如何重启同一个库，如何保留未结算请求？ |
| AI 编程助手或新会话 | [仓库约定](../../AGENTS.md) → [AI 协作与交接](../development/ai-collaboration.md) | 当前任务、验收证据和授权边界在哪里？ |

## 第一次改代码

先在[架构图](../architecture/overview.md)找到项目管理，再用[本地练习](getting-started.md)创建一个合成项目。根据 [SDD 实例](../development/sdd-workflow.md)从 AC-06 找到预算解析器，按[贡献指南](../../CONTRIBUTING.md)准备分支，完成[首次贡献](first-contribution.md)。能解释一个有效输入为何通过、一个无效输入为何被拒，并能给出验证证据，即可接手同类任务。

长期维护时从当前分支的规格和验证记录恢复上下文。交接可使用[简短模板](../development/ai-collaboration.md#交接模板)，无需历史聊天记录。

正式环境排障请看[连接检查和离线核对](platforms.md#live-连接与费用核对)。
