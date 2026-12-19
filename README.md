# ResearchOS

ResearchOS v0.1 支持在本机管理研究项目。填写项目名称和研究主题即可保存草稿。研究目标、范围和日元预算可稍后补充。资料齐备后，应用只提示规划条件已满足，不调用模型或产生费用。

## 本地启动

使用 Node.js 24 和 pnpm 11。首次安装需要获取依赖，包括与本机匹配的 better-sqlite3 原生模块。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

打开终端输出的本机地址，进入 `/projects`。运行生产版本时依次执行 `pnpm build` 和 `pnpm start`。服务仅监听 `127.0.0.1`，开发和生产服务分开启动。

项目保存在 `~/.research-os/projects.sqlite`。可在启动前设置环境变量 `RESEARCH_OS_DATA_DIR` 指向其他绝对目录。首次启动会自动迁移。使用同一个目录即可在重启后继续研究。

- 项目预算默认留空，可输入 1 至 999,999,999 日元的整数，支持全角数字和三位逗号分组。
- 保存时遇到“提交结果待核对”，请在原标签页点击“重试核对”。浏览器允许暂存时，刷新后仍可用原请求核对。
- 多窗口修改发生冲突时，先对照最新资料和本地输入，再从最新版重新编辑。已归档项目可从归档列表或原链接只读打开。

## 验证

提交前在仓库根目录运行 `pnpm verify`，与 GitHub CI 使用相同的检查顺序。浏览器验收使用临时数据库。首次运行前可用 `pnpm exec playwright install chromium` 安装浏览器，也可通过 `CHROMIUM_PATH` 选择已安装的 Chromium。详见[离线验收指南](specs/001-project-management/quickstart.md)。

| 命令 | 作用 |
| --- | --- |
| `pnpm format:check` / `pnpm format` | 检查格式或用 Prettier 写回文件 |
| `pnpm lint` / `pnpm lint:fix` | 运行 ESLint 或应用可自动修复的规则。任何警告都会使检查失败 |
| `pnpm verify:quick` | 格式、ESLint、类型、单元、集成、属性、差分及规则测试 |
| `pnpm verify:smoke` | 生产构建后运行 AC-01 和 AC-10 浏览器冒烟 |
| `pnpm verify` | 依次检查格式、ESLint、类型、测试、生产构建和浏览器场景。首个失败会中止后续步骤 |

[ESLint 配置](eslint.config.mjs)检查 TypeScript 类型、Promise、React Hooks、TanStack Router 和模块依赖。[Prettier 排除清单](.prettierignore)保留文档、契约样例和生成文件的原始布局。

[产品路线图](specs/product/roadmap.md) · [项目管理规格](specs/001-project-management/spec.md) · [技术设计](specs/001-project-management/plan.md) · [实施任务](specs/001-project-management/tasks.md) · [PR 审查流程](docs/development/review-workflow.md)
