# 新成员常见问题

## 安装或测试无法启动

- 锁文件或版本不符时，对照 [.node-version](../../.node-version)、[package.json](../../package.json) 和[安装步骤](getting-started.md)。在仓库根目录使用锁定安装。遇到 better-sqlite3 原生模块加载失败，先核对 Node ABI 与系统架构。没有预编译包时需要 Python、make 和 C++ 编译工具链。按项目[构建许可](../../pnpm-workspace.yaml)在正确环境重新安装。
- 浏览器缺失时运行 `pnpm exec playwright install chromium`。已有 Chromium 时将 `CHROMIUM_PATH` 设为可执行文件的绝对路径。Linux 系统库缺失时参考 [CI 安装命令](../../.github/workflows/ci.yml)，系统安装可能需要管理员权限。
- `pnpm verify` 在首个失败步骤停止。查[测试指南](../development/testing.md)复跑该场景，再回到完整验收。浏览器冒烟不会覆盖全部规划流程。

## 重启后看不到原项目

先检查当前终端的 `RESEARCH_OS_DATA_DIR`、实际访问的端口和归档列表。默认库在 `~/.research-os/projects.sqlite`。再次执行 `mktemp -d` 会得到另一个目录。停止当前服务，把变量设回最初的绝对路径再启动。迁移失败时保留原库，按[升级与回退](../../README.md#升级与回退)处理。

## 资料齐全，为什么不能报价

当前版本默认没有已验证的模型通道。配置个人密钥也不能完成出口、计量和恢复验证。演示使用[合成规划场景](../development/testing.md)。Claude 审查的订阅凭证只供独立审查使用。

## 保存或授权后断线

回到原标签页，先按[时序指南](../architecture/data-flow.md)核对。遇到冲突先保留本地输入并对比最新版。关闭标签页不会撤销已送达的授权，未决费用需保留原记录。

## 本地打开的文档链接在 GitHub 上找不到

核对当前分支和提交。未合并的文件需在对应分支或本地查看，分享固定版本时使用该提交的永久链接。仓库文档使用相对路径。可执行 `pnpm docs:check` 找到损坏的本地目标。
