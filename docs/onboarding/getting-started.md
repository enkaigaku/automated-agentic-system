# 从空目录到第一个项目

以下命令使用 Bash。只用合成资料，无需模型凭证、GitHub Secret 或云数据库。首次下载源码、依赖及浏览器需要联网。

## 准备工作

安装 Git、[指定 Node.js 24 版本](../../.node-version)和 [packageManager 指定的 pnpm](../../package.json)。当前为 Node.js 24.22.3 和 pnpm 11.25.0。没有 pnpm 时可在所用 Node 环境运行 `npm install --global pnpm@11.25.0`。完整验证还用到 Bash、jq 和 Chromium。

```sh
git clone https://github.com/enkaigaku/automated-agentic-system.git
cd automated-agentic-system
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm docs:check
```

已取得源码的成员可从版本检查开始。后续命令都在包含 [pnpm-workspace.yaml](../../pnpm-workspace.yaml) 的根目录执行。若要跟随尚未合并的变更，请先切换到对应分支。

## 启动与重启

```sh
pnpm run setup offline
export RESEARCH_OS_DATA_DIR="$(mktemp -d)"
echo "$RESEARCH_OS_DATA_DIR"
pnpm dev
```

记下打印的绝对路径。打开终端提示的本机地址，访问 `/projects`。数据目录只创建一次，重启时复用它。

1. 点击「新建项目」，填写项目名称「东京访谈预研」、研究主题「东京独居老人占比」，其余留空。点击「创建项目」。详情应提示待补研究目标、研究范围和项目预算。记下详情地址。
2. 在终端按 Ctrl+C 停止服务，在**同一终端**再次运行 `pnpm dev`。从项目列表重新打开原项目，确认没有重复记录。换了终端时先把 `RESEARCH_OS_DATA_DIR` 设回记录的目录。
3. 编辑项目，填写目标「决定是否访谈」、范围「东京都，65 岁及以上，最近两个可比年份」、预算 `５,０００`。点击「保存修改」，核对金额为 5,000 日元。
4. 保持服务端变量 `RESEARCH_OS_PLANNER_CONFIG` 未设置。打开「研究规划」，应看到模型通道尚未验证的提示。补齐条件不会触发模型请求。用 Ctrl+C 停止服务。想查看报价和确认的完整交互，按[测试指南](../development/testing.md)运行合成场景。

默认库为 `~/.research-os/projects.sqlite`。上面的隔离练习只会在指定目录建库。练习结束后在当前终端运行 `unset RESEARCH_OS_DATA_DIR` 恢复默认配置。临时目录可能随系统清理，正式研究请使用稳定路径并[备份](../../README.md#升级与回退)。

遇到问题查 [FAQ](faq.md)。接下来沿着[一次保存](../architecture/data-flow.md)看代码，再试[首次贡献](first-contribution.md)。
