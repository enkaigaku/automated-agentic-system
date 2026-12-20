# Phase 0.7 · 新成员入职与知识维护

2026-12-20 · 基线 `79ec8c8`（PR #3）。本阶段沿用 [Phase 0.6](phase-0.6.md) 的工程验收方式，独立于产品版本号。遵循[项目宪法](../../.specify/memory/constitution.md) P-01、P-02、P-03、P-08 和 P-11。

## 目标与边界

首次接触仓库的开发者或新会话，应能在没有原团队聊天记录、真实数据或模型凭证的条件下找到当前交付范围、启动应用、追踪一个请求、完成可回滚的小改动并核对结果。产品交互、模型权限、预算规则与部署方式不变。教学用的新增断言只保留在独立演练目录中。

## 任务与验收

| 任务 | 需求与验收 | 交付物 |
| --- | --- | --- |
| T01 | O-AC-01 从仓库首页识别可用能力和未开放能力，进入唯一入门路线 | [README](../../README.md) |
| T02 | O-AC-02 能选分支、找到贡献与合并规则，并按当前提交记录证据 | [CONTRIBUTING](../../CONTRIBUTING.md) 和 [PR 模板](../../.github/pull_request_template.md) |
| T03 | O-AC-03 不同角色能选择路径，在独立目录完成创建、重启和查看规划 | [入门路线](../onboarding/README.md)、[本地练习](../onboarding/getting-started.md)、[首次贡献](../onboarding/first-contribution.md)与 [FAQ](../onboarding/faq.md) |
| T04 | O-AC-04 每个应用与包可从架构图追到源码和测试，分清浏览器、服务端和可信通道 | [架构概览](../architecture/overview.md)与[模块地图](../architecture/module-map.md) |
| T05 | O-AC-05 能解释提交后断线、授权后断线、版本冲突及核费 | [业务时序图](../architecture/data-flow.md) |
| T06 | O-AC-06 用现有 SPEC 从需求追到验收、实现和测试，知道哪些变更需先澄清 | [SDD 指南](sdd-workflow.md) |
| T07 | O-AC-07 能交接给新会话，明确开发、只读审查、付费及合并权限 | [AI 协作](ai-collaboration.md)和[测试指南](testing.md) |
| T08 | O-AC-08 本地与 CI 发现损坏的相对链接、锚点、根脚本和遗漏的模块。保留正常对照，绝不执行文档内容 | [文档检查](../../verification/docs.mjs)及 [Node 测试](../../verification/docs.test.mjs) |
| T09 | O-AC-09 审查规则按路径选择，核对文档与代码差异。待审分支不能更改本次审查依据 | [审查指引](review-workflow.md#文档一致性)、[路径规则](../../verification/reliability.json)与[回归测试](../../verification/review.test.mjs) |
| T10 | O-AC-10 在不带依赖和产物的源码副本中走完入门路线，记录首次贡献前后实测 | 本文演练记录 |

## 实施与验证方案

先核对当前 main 的接口、构建与审查规则。通过 README 分流，规格和 ADR 保留权威定义，操作指南链接原文。先以缺陷样例验证检查器和审查路径，再写入指南并接入 `pnpm verify:quick`。语义和运行结果由读者与审查者核对。参考 [验证场景表](../../verification/feature-map.md)。新审查项先观察，保留现有触发条件与只读隔离。最终在临时库运行 `pnpm verify`。没有研究 Agent 行为变化，无需新增真实模型评测。

## 演练记录

2026-12-20，基于 `79ec8c8` 加本阶段工作区差异。Linux、Node.js 24.22.3、pnpm 11.25.0、系统 Chromium。由同一开发会话模拟新成员，使用独立 Git 目录、临时 SQLite 和合成数据，未招募外部体验者。

1. 只复制受版本控制的源码和本次新文件，排除依赖、数据库、旧 Git 历史和构建产物。在副本创建练习分支，复用本机下载缓存执行 `pnpm install --frozen-lockfile`。安装成功，`pnpm docs:check` 覆盖 43 份 Markdown 和 5 个工作区模块。
2. 在开发服务用 Chromium 创建「东京访谈预研」。看到三项待补充资料，停止服务后复用同一目录重启。列表仅一项，原详情地址不变。补齐资料并输入 `５,０００`，规划页显示 5,000 日元，已用和预留均为零，未提供真实生成通道。
3. 沿 SPEC-001 AC-06、T006 到预算测试。副本原有 21 例通过。新增 `０００,００５`，期望故意设为 50 时仅新例失败，实测为 5。改为 5 后 22 例通过。副本与其练习基线仅差一条断言。主工作区未修改产品与预算测试。
4. 文档检查首次在仓库检出缺少全部 5 个模块的地图，补齐后通过。最初 README 未触发文档审查，新增 REL-006 后命中，LICENSE 作为无关路径仍不命中。以 Mermaid 11.12.2 在本地 Chromium 渲染架构图及两张时序图。外站可用性与业务语义仍需人工核实。
5. 练习副本的 `pnpm verify` 通过，Vitest 161 例（含教学用例）、Node 19 例、Chromium 42 例。随后主工作区补充 CI 调用链的回归断言，强化引用式链接和越界样例。两处使用同一文档检查器。

6. 主工作区在 `chore/phase-0-7-onboarding` 完成 T01 至 T10。根目录 `pnpm verify` 通过文档检查、Prettier、ESLint 零警告、严格类型、Vitest 160 例、Node 20 例、生产构建及 Chromium 42 例。记录结果后复查 `pnpm docs:check` 和 `git diff --check`。本地证据对应上述基线与未提交差异，远端 CI 和独立审查结果须在实际 PR 中另行核对。

## 合并后的维护

沿用现有 CI 调用链，文档检查失败会在快速检查阶段停止。Claude 从事件时的可信 main 读取规则，本阶段合并后才在后续符合条件的 PR 中选用 REL-006。未执行外部审查或付费模型调用。首次收到报告时，核对命中路径、使用的基线及误报。后续规格按 [PR 模板](../../.github/pull_request_template.md)说明文档影响。回退本阶段不涉及产品库迁移，检查命令、测试、依赖与指南应一并回退。
