# ResearchOS 的 PR 审查流程

一个功能分支对应一项规格。例如从 `main` 建立 `feature/001-project-management`，按[项目宪法](../../.specify/memory/constitution.md)和[规格](../../specs/001-project-management/spec.md)完成实现和本地验收后，向 `main` 打开 PR。保留项目负责人的合并决定。

## 自动检查

- [CI](../../.github/workflows/ci.yml) 在 PR 和 main 推送上安装锁定版本的依赖，执行 `pnpm verify`。依次运行 Prettier、ESLint（零警告）、类型检查、Vitest、静态规则回归、生产构建和 Playwright。测试使用独立临时库，不需要任何模型凭证。
- 仅当 `verify` 成功后，CI 才调用 [Claude review](../../.github/workflows/claude-review.yml) 处理同仓库用户分支的非草稿 PR，触发时机包括创建、重开、转为可审查和提交更新。外部 fork 不调用 Claude。更新会取消同一 PR 的旧审查。
- Claude Sonnet 根据 [CLAUDE.md](../../CLAUDE.md) 核对变更。审查任务只授予读取权限，使用临时 GitHub 令牌和仓库 Secret `CLAUDE_CODE_OAUTH_TOKEN`。不配置 API Key 兜底。每次运行会使用订阅额度，开发审查用量与应用内的研究预算独立。
- 另一个任务检查提交 SHA，仅向对应 PR 发布最新结果。该任务有评论权限，不检出代码，不接收 Claude 凭证。评论由 GitHub Actions 账号发出。检查成功仅表示报告已生成和发布，合并前仍要阅读报告并对照最新提交。

## 依赖边界

[静态规则](../../eslint.config.mjs)检查静态导入、再导出和使用字符串字面量的动态导入。前端页面不得引用数据库或服务端实现，项目领域层独立于 React、TanStack 和数据库。按 [ADR-001](../architecture/decisions/ADR-001-agent-runtime-abstraction.md)，业务层通过 Runtime Provider 调用模型。为后续的 Agent Runtime 预留 `packages/agent-runtime`，当前不引入模型 SDK。新增 SDK 或别名时更新规则和[回归测试](../../tests/lint.test.mjs)。客户端构建仍检查实际打包的模块，防止间接引入数据库。

## 如何处理审查意见

1. 在当前 Codex 会话中读取 PR 的 CI 记录和 Claude 评论。会话结束后可通过提供 PR 编号继续处理。此工作流不会在后台启动 Codex。
2. 按 [AGENTS.md](../../AGENTS.md) 复核触发条件。记录文件位置、对应验收编号、处理结论与证据。规格有歧义或处理会改变需求时，列出需要负责人决定的事项。
3. 在原分支提交修复和回归测试。核对新提交的 CI 和 Claude 复审。三轮修复仍有分歧时停止追加修改，由负责人决定。该上限约束 Codex 的处理轮次，GitHub 仍会对后续新提交触发审查。
4. 由项目负责人检查剩余风险并决定是否合并。工作流不批准或合并 PR。

## 排查

检查 Actions 中的 `review` 与 `publish` 两个任务。缺失、过期或额度不足的凭证须由维护者在 GitHub Actions Secrets 中处理。只在受信任的本机用 `claude setup-token` 生成凭证，禁止把值放进日志、聊天、仓库或 PR。审查失败或缺少结果时，先排查故障再重跑对应工作流。
