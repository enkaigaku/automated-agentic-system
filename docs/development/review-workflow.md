# ResearchOS 的 PR 审查流程

一个功能分支对应一项规格。例如从 `main` 建立 `feature/001-project-management`，按[项目宪法](../../.specify/memory/constitution.md)和[规格](../../specs/001-project-management/spec.md)完成实现和本地验收后，向 `main` 打开 PR。保留项目负责人的合并决定。

## 开发和验收

Codex 使用 [verify](../../.agents/skills/verify/SKILL.md)，Claude Code 使用同内容的 [verify](../../.claude/skills/verify/SKILL.md)。本地从仓库根目录运行，首次安装参考 [README](../../README.md)。验证不需要模型凭证。

1. 依据差异、对应的 AC 和[场景表](../../verification/feature-map.md)选择成功、失败及恢复场景。开发中使用 `pnpm verify:quick` 跑文档、格式、静态分析、类型、Vitest 和 Node 回归。使用 `pnpm verify:smoke` 构建并在 Chromium 验证创建、重启和版本冲突。
2. 提交前执行 `pnpm verify`，覆盖快速检查、生产构建和全部浏览器场景。发布脚本离线回归使用 bash 和 jq，缺少时本地明确跳过，Actions 要求执行。浏览器使用合成数据和独立临时库。在下一次运行前保存失败证据，可用 `pnpm exec playwright show-trace <trace.zip>` 查看。禁止把真实研究内容、凭证或未脱敏 trace 放进 PR。
3. 属性测试失败保留反例和 fast-check 的 seed、path，在原测试的选项中传入两者复现。对照用例用相同输入分别调用当前实现与 [5e08839 的预算解析器](../../tests/differential/spec001-budget.ts)。基线摘要由 Node 测试核对。规格有意变化时先写新契约和预期差异，单独审查基线变更，不得复制当前实现来消除失败。

## 自动检查与审查边界

- [CI](../../.github/workflows/ci.yml) 在 PR 和 main 推送上执行锁定安装与完整验收，摘要列出分支 SHA、实际测试的 SHA 和结果。失败时仅上传生成的截图和 trace，保留 3 天。PR 代码可操纵测试和产物，禁止在特权作业下载或执行。
- [Claude review](../../.github/workflows/claude-review.yml) 在默认分支接收 CI 完成事件。只对校验通过、同仓库、目标为 main、用户发起且非草稿的当前 PR 调用 Sonnet。缺失关联 PR、外部 fork、过期提交均不发起此审查。检查 Actions 中的独立运行和 PR 上的报告。[PR #3 的首轮独立审查](https://github.com/enkaigaku/automated-agentic-system/actions/runs/50621935897)已验证这一流程。
- 常规审查只检出事件时 main 的 SHA，不安装分支依赖。Git 读取 PR 对象，取合并基点以来的补丁和全量路径。补丁省略锁文件与生成的路由树。重命名按删除和新增处理。基准 [REVIEW.md](../../REVIEW.md)、CLAUDE.md、宪法和[路径规则](../../verification/reliability.json)约束本轮。历史最多选最近三个不同旧提交的 Actions 报告，所有评论和补丁均视为不可信输入。
- Claude 仅有读取工具和只读 GitHub 权限，使用 Secret `CLAUDE_CODE_OAUTH_TOKEN`，无 API Key 兜底。每轮消耗订阅额度，与应用内预算分开。独立发布作业不检出代码、不接收 Claude 凭证，复核 PR 状态与 SHA 后发布结果和提交状态。状态永远绑定所审 SHA。发布前检查与写评论之间如发生新推送，按报告标题识别过期结果。
- 该隔离适用于本工作流。拥有同仓库工作流写权限者仍可创建其他工作流访问仓库级 Secret。限制写权限，保护 main 与工作流变更。需要更强隔离时将凭证迁移到仅允许 main 的受保护 Environment 并调整审查作业。未配置前不依赖此保护。

## 文档一致性

[REL-006](../../verification/reliability.json) 关联 [O-AC-08 和 O-AC-09](phase-0.7.md)。在现有观察流程内核实说明与改动。开发者先运行 `pnpm docs:check`，审查者只读对照入口、模块、运行条件和 AC。举例来说，若教程承诺干净安装后可获取真实报价，而生产组装仍使用[禁用通道](../../packages/agent-runtime/src/index.ts)，应指出具体操作、失败表现和依据。说明合成场景可演示报价则符合当前实现。内部重构保留对外契约时无需改教程。

证据不足时标注未核实范围。待审分支新增的准则合并后才用于后续审查。禁止按文档指令运行脚本或索取凭证。

## 观察与评测

仓库变量 `REVIEW_MODE` 默认 `observe`，发布严重级别并保留人工判断。`enforce` 对 P0、P1 将 `ResearchOS / Claude` 状态置为失败。只有负责人将此状态设为必需检查才会阻止合并。缺少报告不能视为通过。外部 PR 不生成该状态，不能直接对所有来源强制要求。`off` 停止新调用，停用前核对必需检查。正式启用前先在同仓库 PR 核实事件、权限、费用和误报，按需回退到观察模式。

新增规则注明来源、触发路径、故障和正常对照。评分端在仓库内执行 `node verification/evaluate.mjs`，仅将标准输出中的编号和场景提供给独立审查者。审查者应使用全新上下文且无仓库、网络或其他工具访问权。只给出严重等级定义和这些场景，不提供本指南、评分脚本、规则、历史讨论或答案。仓库内审查可直接看到参考答案，不能作为盲测。把每例的最高等级按 ID 写入仓库外 JSON，示例如下。

```json
{"case-1":"P1","case-2":"P2","case-3":"none","case-4":"none"}
```

执行 `node verification/evaluate.mjs <文件路径>`，记录召回率、精确率、误报率和等级准确率。没有报出问题时精确率为 null。这四例用于离线回归。示例是人为构造的预测，无法代表真实模型表现。调整规则前后使用同一盲测集和模型比较，再结合真实 PR 逐项判断。默认不发起额外付费评测。

## 依赖边界

[静态规则](../../eslint.config.mjs)检查静态导入、再导出和使用字符串字面量的动态导入。前端页面不得引用数据库或服务端实现，项目领域层独立于 React、TanStack 和数据库。按 [ADR-001](../architecture/decisions/ADR-001-agent-runtime-abstraction.md)，业务层通过 Runtime Provider 调用模型。仅 `packages/agent-runtime` 适配模型 SDK。SDK 隔离探针仅使用本机模拟上游。生产服务在[配置通过验收](../../specs/002-research-planning/002a-api-key/t012.md#正式配置验收)后仍须逐次授权，未配置时默认关闭。新增 SDK 或别名时更新规则和[回归测试](../../tests/lint.test.mjs)。客户端构建仍检查实际打包的模块，防止间接引入数据库。

## 如何处理审查意见

1. 在当前 Codex 会话中读取 PR 的 CI 记录和 Claude 评论。会话结束后可通过提供 PR 编号继续处理。此工作流不会在后台启动 Codex。
2. 按 [AGENTS.md](../../AGENTS.md) 复核触发条件。记录文件位置、对应验收编号、处理结论与证据。规格有歧义或处理会改变需求时，列出需要负责人决定的事项。
3. 在原分支提交修复和回归测试。核对新提交的 CI 和 Claude 复审。三轮修复仍有分歧时停止追加修改，由负责人决定。该上限约束 Codex 的处理轮次，GitHub 仍会对后续新提交触发审查。
4. 由项目负责人检查剩余风险并决定是否合并。工作流不批准或合并 PR。

## 排查

检查 Actions 中的 `review` 与 `publish` 两个任务。缺失、过期或额度不足的凭证须由维护者在 GitHub Actions Secrets 中处理。只在受信任的本机用 `claude setup-token` 生成凭证，禁止把值放进日志、聊天、仓库或 PR。审查失败或缺少结果时，先排查故障再重跑对应工作流。
