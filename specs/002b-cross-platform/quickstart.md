# SPEC-002B · 验收记录

[规格](spec.md) · [可复现的宿主与容器步骤](../../docs/onboarding/platforms.md) · [CI](../../.github/workflows/ci.yml)

基线 cfbb058。使用合成项目、临时目录和假密钥。最终提交的完整验证、矩阵运行和 Claude 审查按 SHA 记录在本规格 PR。

| 条件 | 反例、对照与证据 |
| --- | --- |
| AC-01 | 云机使用 Docker VFS，精简镜像在创建容器时空间不足，已清理此次镜像。Compose 配置解析通过。CI 的 linux-dev 以两种架构分别安装、构建、重建并检查 SQLite 文件和 CLI |
| AC-02 | 初始运行显式 setup 缺失脚本。[主机回归](../../verification/platform.test.mjs)覆盖交互缺省、重启选择、非法输入、清理环境和容器拒绝 Live |
| AC-03 | 初始[模拟回归](../../tests/planning/mock.test.ts)缺少 Provider。接入后用临时 HOME 启动开发服务，[HTTP 冒烟](../../scripts/smoke.mjs)识别模拟页头和 mock-local，报价 100、拒绝风险 422、接受 202、v1 和模拟结算 3 日元。重开库核对不重复计费 |
| AC-04 | 初始合法假凭证无法导入。主机测试验证 CRLF 单行导入、密钥不回显、评测模板、0600 权限、多行、链接、公开目录和已存在文件。真实宿主凭证库管道需实机检查 |
| AC-05 | [配置回归](../../tests/planning/gateway.test.ts)覆盖过期、架构不匹配和旧配置。普通云沙箱 bwrap 在 uid map 被拒。外层 Linux x64 用生产产物和合成上游独立验证六组探针与十个隔离用例，停止后新增转发均为零 |
| AC-06 | [完整验证](../../docs/development/testing.md)及 CI 分别承担应用回归、桌面系统无密钥工具检查和原生 Linux 容器验证。主机脚本的通过不等于 VS Code、Docker Desktop 或 WSL2 实机通过 |

首次完整回归 192 项 Vitest 通过，Node 的 V-AC-03 因原 CI 仅允许 verify 一个作业而失败。更新[精确清单](../../verification/review.test.mjs)并逐项断言只读继承、检出不保留凭证、无独立密钥引用和审查动作。审查仍由默认分支在整个 CI 成功后单独触发。

## Evaluate

不改变真实提示、工具权限、模型和费用算法。复用 002A 合成样例及固定 E5 边界、断流和重启对照。Mock 仅演练流程，不计入模型质量；无真实出站、付费评测或新增环境准入。未能创建命名空间的机器只能验证拒绝路径。按[回退步骤](../../docs/onboarding/platforms.md#live-准入与凭证)停用。
