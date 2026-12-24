# 任务与一致性分析

- [x] T001 · FR-01 / AC-01 · 生成有界报告。packages/planning/src/report.ts
- [x] T002 · FR-02 / AC-02 · 保留报告历史。packages/database/src/research.ts 与 Report.tsx。依赖 T001
- [x] T003 · FR-03 / AC-03 · 复验 MVP。tests/planning/report.test.ts 与浏览器恢复。依赖 T002

逐项对照[需求](spec.md)和[方案](plan.md)。验证数据归属、停止与失败路径，确认测试不依赖私人凭据。P-03 至 P-06 的授权、可观测性、恢复和预算约束继续适用。

## 验证与评测

[固定回归](../../tests/planning/report.test.ts) · [浏览器演练](../../tests/e2e/research.spec.ts)。以本次 PR 的提交和 CI 记录为准。

产品样例 v1。AC-01 原文 3/3、计算引用 A 和 C 均可定位，问题 2/2，增加 2 个百分点。AC-02 原文 2/2、问题 2/2，无同口径趋势。AC-03 至 06 见 003 运行与 004 采集回归。固定样例虚构引用、越权和超预算许可均为零，合成研究模型支出 0 日元。真实资料不沿用离线准确率。
