# Phase 0.6 · 验证闭环

2026-12-18 · SPEC-002 开工前的工程基线，独立于产品 v0.6。依据 [P-01、P-05、P-08、P-11](../../.specify/memory/constitution.md) 和 [Claude Code 团队的验证方法](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/)。

开发者要能本地重现真实故障。审查者需要区分可信规则、待审内容和上轮意见。负责人要看到当前提交的验证证据与未解决的问题。

本阶段的验收使用 V-AC 编号，产品行为按所属 SPEC 的 AC 编号追溯。

| 需求 | 验收 | 任务及证据 |
| --- | --- | --- |
| FR-01 提交前运行真实应用 | V-AC-01 统一入口覆盖静态检查、属性、差分、构建和 Chromium。失败可查截图与 trace | T01 验证技能、失败产物及 CI |
| FR-02 挑战假设 | V-AC-02 随机金额、规范化、重放和归档满足 SPEC-001，固定种子可复现。相同输入与已合并基线比较 | T02 fast-check 和差分测试 |
| FR-03 审查依据不可由本次补丁替换 | V-AC-03 基准规则选择覆盖新增、删除及重命名。带凭证任务不执行分支代码、不导入 PR 产物 | T03 审查工作流和选择器 |
| FR-04 复审沿用证据 | V-AC-04 校验仓库、PR 和 SHA。按提交关联过往报告，过期不发布，三轮仍未解决则交接 | T04 历史筛选、模式和回归测试 |
| FR-05 评估检查质量 | V-AC-05 用 PR #1 的已知缺陷与正常控制样例验证召回、误报统计。新增规则先观察 | T05 离线评测、交接和审查指南 |

正式结果保存在同一 PR。风险包括错误地信任分支脚本、公开失败产物中的敏感内容以及自动修复循环。采用隔离作业、合成数据和有限轮次处理。无产品模型请求，不修改项目数据或 SPEC-002 的产品选择。

## 交给 SPEC-002 的工作

SPEC-002 已在原分支同步 main。PR #3 的首次 CI 失败后未执行审查。修复后，提交 `d69cd25` 的 [CI](https://github.com/enkaigaku/automated-agentic-system/actions/runs/50621658944) 成功并触发[独立审查和发布](https://github.com/enkaigaku/automated-agentic-system/actions/runs/50621935897)。基准 `c8dc928` 命中 REL-001 至 REL-005，首轮没有旧报告。[报告](https://github.com/enkaigaku/automated-agentic-system/pull/3#issuecomment-7886269884)和提交状态均对应同一 SHA。PR #3 随后移除仅供 PR #2 使用的 bootstrap-review 作业及对应排除条件。后续复审按[审查指南](review-workflow.md)核对旧报告与当前 SHA。

规划实现按已确认的规格补充生成报价、取消、重复计量、旧版本只读和迟到结果的测试。先用受控 Provider 和合成数据验证，真实付费请求另行授权。合并仍由负责人决定。无人值守修复需要单独约定凭证、成本和停止条件，本阶段由当前 Codex 会话处理。
