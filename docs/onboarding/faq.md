# 新成员常见问题

如果项目切换模式后消失，先对照[数据目录与容器卷](platforms.md)。Mock 使用独立库。Dev Container 不能运行 Live，隔离失败时不要放宽容器权限。

## 安装或测试无法启动

- 锁文件或版本不符时，对照 [.node-version](../../.node-version)、[package.json](../../package.json) 和[安装步骤](getting-started.md)。在仓库根目录使用锁定安装。遇到 better-sqlite3 原生模块加载失败，先核对 Node ABI 与系统架构。没有预编译包时需要 Python、make 和 C++ 编译工具链。按项目[构建许可](../../pnpm-workspace.yaml)在正确环境重新安装。
- 浏览器缺失时运行 `pnpm exec playwright install chromium`。已有 Chromium 时将 `CHROMIUM_PATH` 设为可执行文件的绝对路径。Linux 系统库缺失时参考 [CI 安装命令](../../.github/workflows/ci.yml)，系统安装可能需要管理员权限。
- `pnpm verify` 在首个失败步骤停止。查[测试指南](../development/testing.md)复跑该场景，再回到完整验收。浏览器冒烟不会覆盖全部规划流程。

## 重启后看不到原项目

先检查当前终端的 `RESEARCH_OS_DATA_DIR`、实际访问的端口和归档列表。默认库在 `~/.research-os/projects.sqlite`。再次执行 `mktemp -d` 会得到另一个目录。停止当前服务，把变量设回最初的绝对路径再启动。迁移失败时保留原库，按[升级与回退](../../README.md#升级与回退)处理。

## 资料齐全，为什么不能报价

默认关闭生成。先核对页面提示和[配置条件](../../specs/002-research-planning/002a-api-key/quickstart.md)。即便有 API Key，报价资料过期、隔离自检失败或尚未通过真实评测也会阻断报价。密钥仅放在工作区外的私有文件。认证被拒后核对授权与文件并重启，不会自动切换订阅。Claude 审查凭证只供独立审查使用。演示使用[合成规划场景](../development/testing.md)。

若显示费用待核对，使用「核对原请求」。完整用量可以结算 API 用量成本，实际账单缺失显示“未提供”。用量不全时保留预留，不要删除数据库或再发一次。

即使上游返回 HTTP 429 限流，单凭状态码也无法核实费用。若缺少该次调用的最终用量，「核对原请求」只会重查本地记录，不会重发或自动释放预留。当前没有手动解锁入口，项目可能长期无法再次生成。

## 保存或授权后断线

回到原标签页，先按[时序指南](../architecture/data-flow.md)核对。遇到冲突先保留本地输入并对比最新版。关闭标签页不会撤销已送达的授权，未决费用需保留原记录。

## 本地打开的文档链接在 GitHub 上找不到

核对当前分支和提交。未合并的文件需在对应分支或本地查看，分享固定版本时使用该提交的永久链接。仓库文档使用相对路径。可执行 `pnpm docs:check` 找到损坏的本地目标。
