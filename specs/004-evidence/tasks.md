# 任务与一致性分析

- [x] T001 · FR-01 / AC-01 · 合并重复采集。packages/planning/src/evidence.ts
- [x] T002 · FR-02 / AC-02 · 识别转载。原始网址有向关系及不确定分组。依赖 T001
- [x] T003 · FR-03 / AC-03 · 从项目回溯原文。apps/web/src/features/research/Evidence.tsx 与表单。依赖 T002

逐项对照[需求](spec.md)和[方案](plan.md)。验证数据归属、停止与失败路径，确认测试不依赖私人凭据。P-03 至 P-06 的授权、可观测性、恢复和预算约束继续适用。

## 验证与评测

[固定回归](../../tests/planning/evidence-library.test.ts) · [浏览器演练](../../tests/e2e/research.spec.ts)。以本次 PR 的提交和 CI 记录为准。

合成案例包含六条采集，合并一个重复段落，保留五条证据和两个原始出处。循环及矛盾转载计零。双任务读回时保留两条事件路径，单次工具成本不变。
