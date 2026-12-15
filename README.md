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

依次运行 `pnpm typecheck`、`pnpm test`、`pnpm build`、`pnpm test:e2e`。浏览器验收使用临时数据库，支持通过 `CHROMIUM_PATH` 选择浏览器。详见[离线验收指南](specs/001-project-management/quickstart.md)。

[产品路线图](specs/product/roadmap.md) · [项目管理规格](specs/001-project-management/spec.md) · [技术设计](specs/001-project-management/plan.md) · [实施任务](specs/001-project-management/tasks.md) · [PR 审查流程](docs/development/review-workflow.md)
