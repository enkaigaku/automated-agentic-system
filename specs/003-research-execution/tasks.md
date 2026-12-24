# 任务与一致性分析

- [x] T001 · FR-01 / AC-01 · 绑定版本与授权。packages/planning/src/research.ts 与数据库迁移 0004
- [x] T002 · FR-02 / AC-02 · 本地运行与检查点。packages/database/src/research.ts 与 packages/agent-runtime/src/research.ts。依赖 T001
- [x] T003 · FR-03 / AC-03 · 可见进度与取消。apps/web/src/features/research、同源接口和浏览器测试。依赖 T002

逐项对照[需求](spec.md)和[方案](plan.md)。验证数据归属、停止与失败路径，确认测试不依赖私人凭据。P-03 至 P-06 的授权、可观测性、恢复和预算约束继续适用。

## 验证与评测

[固定回归](../../tests/planning/research.test.ts) · [浏览器演练](../../tests/e2e/research.spec.ts)。以本次 PR 的提交和 CI 记录为准。

原无执行入口。使用同一组合成计划，两任务在 3 日元上限下只受理一次 3 日元操作，保存一份摘录。重放不产生第二次扣款。版本失效不派发，取消后不接受迟到输出。外部资料可用性需另测。

审查回归。另一窗口调整预算，刷新后原授权勾选必须清除。刷新后原文网址与定位仍可回溯。两个任务恰好用完额度时正常结束。反例和对照见浏览器及运行回归。
