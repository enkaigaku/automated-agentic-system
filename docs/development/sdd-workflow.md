# 用规格驱动一次变更

从[当前交付状态](../../specs/product/roadmap.md)定位产品版本，以[宪法](../../.specify/memory/constitution.md)约束交付。每个编号只在其所属规格内唯一。记录时写完整的 SPEC-001 AC-06。

| 阶段 | 产出与进入下一步的条件 | 参考 |
| --- | --- | --- |
| Specify | 写用户故事、可观察需求 FR、验收条件 AC 和明确排除的能力 | [项目规格](../../specs/001-project-management/spec.md) |
| Clarify | 将影响费用、隐私、授权、版本语义的歧义交给负责人，结论回填规格 | [规划规格](../../specs/002-research-planning/spec.md) |
| Plan | 定义模块、数据、契约、验证和回退。涉及 Agent 时写明权限、停止信号和评测 | [计划](../../specs/002-research-planning/plan.md) · [Agent 契约](../../specs/002-research-planning/agent.md) |
| Tasks | 按依赖拆出能单独验证的任务，列文件、FR、AC 和完成条件 | [任务](../../specs/002-research-planning/tasks.md) |
| Analyze | 对照规格、契约、任务与验收，补缺口，解决阻断项 | [一致性分析](../../specs/002-research-planning/analysis.md) |
| Implement / Verify | 先复现，再实现和回归。更新任务勾选、文档与当前 SHA 的验证证据 | [测试指南](testing.md) · [验收矩阵](../../specs/002-research-planning/quickstart.md) |
| Evaluate | 按固定样例比较 Agent 行为、质量和费用。无关变更注明适用性 | [合成评测](../../tests/planning/evals/) |

## 从一句需求追到代码

“预算允许留空，填入后应按整数日元校验”对应 SPEC-001 的 FR-04、[AC-06](../../specs/001-project-management/spec.md#ac-06-预算样例)。[T006](../../specs/001-project-management/tasks.md)要求覆盖全角数字和分组错误。读[预算测试](../../packages/projects/src/budget.test.ts)和[实现](../../packages/projects/src/budget.ts)，再从[场景表](../../verification/feature-map.md)找浏览器断言。完整路径可在[首次贡献](../onboarding/first-contribution.md)演练。

补齐现有规则的测试可直接关联原 AC。若要允许小数或改变支出授权，先回到 Clarify，评估存储、契约、前端和历史差分基线的影响。工程改进可像 [Phase 0.7](phase-0.7.md) 一样合并记录范围、计划、编号与验收，保留产品编号顺序。
