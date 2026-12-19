---
name: verify
description: 验证 ResearchOS 变更、复现失败和复核 PR 审查。适用于开发中自测、提交前验收和修复后回归。
---

1. 从仓库根目录读取 AGENTS.md、项目宪法、对应规格、docs/development/review-workflow.md。核对分支、HEAD 和工作区差异，包含未跟踪文件。列出受影响的 AC、失败条件和需要观察的结果。没有约定的行为先标明假设。
2. 对照 verification/feature-map.md 与 verification/reliability.json 选择场景。开发中用 pnpm verify:quick 或 pnpm verify:smoke，提交前和默认验收运行 pnpm verify。只使用合成数据与临时数据库，禁止调用真实付费模型。不要用局部检查代替完整验收。
3. 失败时保留最小输入、seed、path 或截图与 trace。先写能重现问题的回归并观察其失败，再做最小修复、复跑原场景和完整验收。未经授权只报告，不改代码。不得为消除失败降低断言。
4. 按提交号记录场景、命令、期望、实测、未覆盖项和风险，脱敏后写入获准操作的 PR 或当前回复。只将最新 SHA 的报告视作本轮反馈，逐项核实。最多三轮修复与复审，规格分歧或未解决项交负责人。不得自行推送、调用付费审查或合并。
