# 任务与一致性分析

- [x] T001 · FR-01 / AC-01 · 持久化暂停。运行状态机与实例归属
- [x] T002 · FR-02 / AC-02 · 跨会话恢复。packages/agent-runtime/src/sessions.ts 与执行循环。依赖 T001
- [x] T003 · FR-03 / AC-03 · 拒绝过期授权。History 操作与跨连接回归。依赖 T002

逐项对照[需求](spec.md)和[方案](plan.md)。验证数据归属、停止与失败路径，确认测试不依赖私人凭据。P-03 至 P-06 的授权、可观测性、恢复和预算约束继续适用。

## 验证与评测

[固定回归](../../tests/planning/resume-run.test.ts) · [浏览器演练](../../tests/e2e/research.spec.ts)。以本次 PR 的提交和 CI 记录为准。

本地检索以最后一个事件作为会话游标。合成两任务中断后从另一连接继续，会话存在和丢失两路均保存原第一条，尝试数为 1 和 2，花费为零。另以 SDK InMemorySessionStore 验证项目隔离和删除回退。不保存或恢复付费规划的对话。
