# 任务与一致性分析

- [x] T001 · FR-01 / AC-01 · 绑定问题和原始来源。packages/planning/src/checker.ts
- [x] T002 · FR-02 / AC-02 · 提取主张并比较口径。统计口径、冲突及限制集合。依赖 T001
- [x] T003 · FR-03 / AC-03 · 标明缺口。apps/web/src/features/research/Checks.tsx。依赖 T002

逐项对照[需求](spec.md)和[方案](plan.md)。验证数据归属、停止与失败路径，确认测试不依赖私人凭据。P-03 至 P-06 的授权、可观测性、恢复和预算约束继续适用。

## 验证与评测

[固定回归](../../tests/planning/checker.test.ts) · [浏览器演练](../../tests/e2e/research.spec.ts)。以本次 PR 的提交和 CI 记录为准。

A 至 D 形成三条原始数字主张，一组同口径变化。A 与 B 不产生趋势。同年异值和预测句均未被当成确定变化。没有新增模型调用。
