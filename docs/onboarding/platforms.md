# 在 Mac、Windows 和 Linux 上开发

第一次建议运行 Mock，用合成主题走完授权、生成和记账，不需要任何个人凭证。容器内使用 Linux 原生架构和 Node.js 24。[验证记录](../../specs/002b-cross-platform/quickstart.md)区分 CI 与实机检查。

## 准备宿主

| 电脑 | 源码与终端 | 运行真实规划的候选环境 |
| --- | --- | --- |
| macOS，含 Apple 芯片 | 安装 Docker Desktop 或支持 Compose v2 的 Linux 容器引擎，在 Mac 终端克隆 | 单独的 Debian Linux 虚拟机，Apple 芯片可选 arm64，无需模拟 x86 |
| Windows | 管理员终端执行 `wsl --install`，按提示重启。启用 Docker Desktop 的 WSL2 集成，在发行版 Bash 的主目录克隆，避开 /mnt/c | 在 WSL2 发行版内直接测试隔离能力。Windows ARM 还需兼容的 Linux ARM64 引擎 |
| Linux | Docker Engine 和 Compose v2，使用普通用户 | 支持非特权用户及网络命名空间的 Linux x64 或 arm64 |

从[入门指南](getting-started.md)取得仓库，进入根目录。确认 `docker compose version` 可用，3000 端口空闲。只对可信的源码执行安装、容器构建和初始化。保持工作区无个人凭证。WSL2 和 Linux 使用常规 Docker 时，若 `id -u` 不为 1000，在第一次构建前运行 `export DEV_UID="$(id -u)"`，从同一终端启动编辑器或 Compose。不要以 root 开发。Mac Desktop 保留默认值。

## 打开工作区

**VS Code** 安装 Dev Containers，Windows 先打开 WSL 窗口。选择 Dev Containers 的 Reopen in Container，等待锁文件安装结束。在容器终端运行以下命令。

```bash
pnpm run setup mock
pnpm dev
```

**其他 IDE** 也可在宿主终端用同一份 [Compose](../../compose.yaml)。

```bash
docker compose up -d --build
docker compose exec dev pnpm install --frozen-lockfile
docker compose exec dev pnpm run setup mock
docker compose exec dev pnpm dev
```

浏览器访问 [项目列表](http://127.0.0.1:3000/projects)，确认页头有“模拟工作区”。创建项目，填齐目标、范围和至少 100 日元的预算。获取报价，先取消，再重新报价并接受风险。应得到带“模拟”的固定草稿、模拟抵扣 3 日元，实际没有请求模型。使用模拟数据，应用库和浏览器本地状态仍会保存操作。

不用参数运行 `pnpm run setup` 可以交互选择，必须保留 run，以免调用包管理器的内置命令。停止服务后再切换。开发选择对同一 Linux 用户生效，写入 `~/.research-os-dev/mode`。浏览器切换模式时关闭旧标签页。

| 入口 | 结果 |
| --- | --- |
| `pnpm run setup offline` 后运行 `pnpm dev` | 默认禁用报价，沿用 `RESEARCH_OS_DATA_DIR` 或 `~/.research-os` |
| `pnpm run setup mock` 后运行 `pnpm dev` | 仅 Vite 开发服务启用模拟，用 `~/.research-os-dev/mock`，忽略外部数据路径 |
| `pnpm run setup prepare` | 仅在独立 Linux 环境导入密钥和评测配置 |
| `pnpm run setup live` | 在独立 Linux 环境单次启动已构建的生产服务，使用正式库和私有配置。不会把 Live 持久设为开发模式 |

按 Ctrl+C 停止。使用 `docker compose down` 保留命名卷。删除卷会同时清除容器用户数据。更换 UID、CPU 或容器引擎前停机并备份整个数据目录，使用独立 Compose 项目重新安装原生依赖。不要在宿主和容器并发构建同一源码。遇到依赖权限问题先核对 UID 和卷归属。完整验收另需[浏览器依赖](../development/testing.md)，镜像未预装 Chromium。

## Live 准入与凭证

开发容器不承载 Live。无需 privileged、Docker socket 或关闭 seccomp。WSL2 或 Linux 虚拟机应单独克隆到 Linux 私有目录，在其中重新按[入门步骤](getting-started.md)安装 Git、Node、pnpm 和依赖。在 Debian 系统可用 `sudo apt-get install bubblewrap` 安装隔离工具。在放入密钥前执行以下无付费检查。

```bash
pnpm build
pnpm sdk:probe
RESEARCH_REQUIRE_ISOLATION=yes RESEARCH_TEST_BUNDLE="$PWD/apps/web/.output/server/planner" pnpm exec vitest run tests/planning/isolated.test.ts
```

六组 SDK 探针及生产包隔离用例必须通过。命名空间、CLI 或动态加载器缺失时继续用 Mock，选择支持隔离的环境。不要将另一架构的构建复制过来。

**首次导入** 在可信的 Linux 终端直接执行 `pnpm run setup prepare`，按提示隐藏输入个人 API Key。也可使用下列系统凭证库之一，通过非交互标准输入导入。两种方式都会在 Linux 的 `~/.config/research-os` 中保留一份独立的明文副本。目录权限 0700，anthropic.key 和 planner.json 均为 0600，已存在时拒绝覆盖。家目录及 .config 必须归本人所有，不能允许组或其他用户写入。保管好虚拟磁盘和备份，勿启用命令跟踪或录屏。

- Mac 在钥匙串访问中创建服务为 ResearchOS、账户为 anthropic 的通用密码。下面假设已配置可信的 SSH 别名 research-linux，远端非交互终端可找到 Node，仓库位于 ~/automated-agentic-system。
- Windows 在个人 Python 环境安装 keyring，用 `python -m keyring -b keyring.backends.Windows.WinVaultKeyring set ResearchOS anthropic` 隐藏输入并存至凭据管理器。第二条管道使用 PowerShell 7.4+，目标为默认 WSL 发行版。
- Linux 可用桌面 Secret Service 和 secret-tool，预先设置 service 和 account 两项属性。

```bash
# macOS → Linux VM
security find-generic-password -s ResearchOS -a anthropic -w | ssh -T research-linux 'cd ~/automated-agentic-system && node scripts/provision.mjs'
```

```powershell
python -m keyring -b keyring.backends.Windows.WinVaultKeyring get ResearchOS anthropic | wsl.exe --exec bash -lc 'cd ~/automated-agentic-system && node scripts/provision.mjs'
```

```bash
# Linux
secret-tool lookup service ResearchOS account anthropic | node scripts/provision.mjs
```

仅完整运行管道，单独执行读取端会打印密钥。系统凭证库和 Linux 文件不自动同步。不要把密钥放在命令参数、环境变量、项目目录或聊天中。

**配置核对** 导入生成的模板采用 [T012](../../specs/002-research-planning/002a-api-key/t012.md) 历史值。核对账号、固定模型和[标准价](https://platform.claude.com/docs/en/about-claude/pricing)，更新五项单价及来源、两个相同的记账汇率及来源，将 fxAsOf 和 validUntil 分别填写为核对时间与共同失效时间，使用 UTC ISO 格式。服务检查格式、正值和时效，不联网获取最新价格。示例按输入 32,000、输出 60,000、缓存 0、单价 2 和 10 美元每百万 token、汇率 150 换算为 99.6 日元。报价应向上取整为 100 日元，条件变化需重算并核实。

**启用** 保留本机 arch。空时间、过期、跨架构配置和 isolated-evaluation 都不能正式报价。仅在负责人对本机、模型、费率、账号和停止机制按 [002A 规则](../../specs/002-research-planning/002a-api-key/quickstart.md#部署与停用)验收后，才能把 approval 改为 validated。付费复验另需授权。备份原库并核清历史在途请求后运行 `pnpm run setup live`。WSL2 可用 localhost 转发，虚拟机可在 Mac 执行 `ssh -N -L 127.0.0.1:3000:127.0.0.1:3000 research-linux`，服务仅监听 Linux 回环地址。先获取并取消报价，核实显示的模型和软上限。这不会验证真实账号。新生成仍需逐次接受在途超支风险。

**回退** 停止授权，核清在途请求，停止生产服务，切回 Offline。轮换时同步更新系统凭证和受限文件，重新核实准入并重启。更换账号勿跨账号重发旧请求。既有 `RESEARCH_OS_PLANNER_CONFIG` 和 `pnpm start` 入口仍可用。

## Live 连接与费用核对

启动时只有通过本机准入的宿主才会向固定 Messages 地址发匿名 HEAD。不发送密钥和研究内容，不创建消息。此检查只验证连通性，不能证明余额或账号有效。需要代理时，使用受信任的 HTTPS_PROXY 与 NODE_EXTRA_CA_CERTS，证书文件可用 SSL_CERT_FILE 指定。检查失败时仍能访问项目，修正网络后重启。不要关闭 TLS 验证。代理与密钥不传入隔离 SDK。

若生成已停止且费用待核对，先点「核对原请求」。这只检查本机证据。明确未连接的调用不参与计费，已转发的调用仍需逐笔核实。旧记录、超时、HTTP 错误或响应不完整均不能凭零估算解锁。若仍未解决，按下列步骤在 Linux 正式库所在主机处理。

1. 负责人停机，备份整个数据目录。在仓库根目录运行 `pnpm planning:reconcile review "$requestId"`，核对调用 ID、原配置版本和 UTC 毫秒时间。可通过 RESEARCH_OS_DATA_DIR 指定停机副本。只有已封存的停止请求、唯一缺失的调用、无冲突且已过该调用 90 秒在途窗口才可补录。
2. 按原账号、密钥标识、模型和时间检查完整的服务商逐笔日志，或检查原调用的宿主连接记录。核实主体由负责人承担。保存不含密钥和研究内容的单笔凭据与核对报告到仓库外，目录权限 0700，文件 0600。无可靠证据就保留预留。重现同类错误、账单总额或暂时查不到记录都不够。
3. 报告为 JSON，填写 `requestId`、`callId`、`configVersion`、`confirmedAt`（UTC ISO 时间）、`source`（`provider-log` 或 `host-trace`）、`evidenceSha256`（凭据文件的 SHA-256 小写十六进制）。确认没有发出时填 `kind` 为 `not-sent`。确有用量时仅接受服务商记录，填 `kind` 为 `usage`、`upstreamId` 为原消息 ID，以及 `usage` 数组，按原报价列全每个 `category` 和非负整数 `units`，不得用猜测值补零。
4. 先在副本运行 `pnpm planning:reconcile apply "$evidenceFile" < "$reportFile"`，核对无误后再对正式库执行。工具核对文件摘要及原绑定，不验证文件来源真伪。相同报告重放不会重复记账。重启后复核费用和可用预算，重新生成仍需新授权。
