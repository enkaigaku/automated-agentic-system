# 参与 ResearchOS 开发

跨平台开发先看[环境与配置](docs/onboarding/platforms.md)，使用临时库练习前切回 Offline。初次访问请先完成[独立环境练习](docs/onboarding/getting-started.md)。只想了解产品的成员可以从[入门路线](docs/onboarding/README.md)选择案例。

## 开始一项变更

1. 读[项目宪法](.specify/memory/constitution.md)、[仓库约定](AGENTS.md)和[路线图](specs/product/roadmap.md)。定位对应规格和 AC，确认负责人已经决定的范围。新能力按 [SDD 流程](docs/development/sdd-workflow.md)先写规格。
2. 在仓库根目录检查分支与未提交内容。保留已有工作，工作区干净时从最新 main 建独立分支。每项 SPEC 单独开 PR。下例为一次教学练习。

```sh
git status --short --branch
git fetch origin main
git switch -c test/budget-example FETCH_HEAD
```

3. 先写能观察到问题的测试，记录失败和正常对照，再做最小改动。纯测试练习见[首次贡献](docs/onboarding/first-contribution.md)。涉及模块边界须同时更新 [ESLint 配置](eslint.config.mjs)和[违规样例](tests/lint.test.mjs)。保留生成文件和历史差分基线的生成方式。
4. 在同一 PR 更新受影响的规格、验收、入门步骤、[模块地图](docs/architecture/module-map.md)与[场景表](verification/feature-map.md)。内部实现调整可说明外部行为不变。

## 交付证据

按[测试指南](docs/development/testing.md)执行 `pnpm verify`，用 `git diff --check` 检查补丁，另查 `git status --short` 覆盖新文件。提交前排除个人数据库、真实研究材料、凭证与调试产物。用 `git rev-parse HEAD` 标记接受审查的提交。变更过代码或文件后重新验证，未提交的差异须单列。

向 main 提交 PR 时按[模板](.github/pull_request_template.md)写明所属 SPEC 或工程任务、预期、实测、限制和回退方式。CI 和 Claude 审查分开运行。根据[审查流程](docs/development/review-workflow.md)逐条核对当前 SHA 的反馈，修复后在同一 PR 补证据。合并由项目负责人决定。[AI 协作](docs/development/ai-collaboration.md)另列推送和费用授权边界。
