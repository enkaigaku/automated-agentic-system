# ADR-001 · 以 Runtime Provider 隔离研究执行环境

日期 2026-12-14 · 状态为已采纳（执行边界和本地优先） · 关联[项目宪法 P-05、P-10](../../../.specify/memory/constitution.md)

## 背景

一次[研究运行](../../../specs/product/glossary.md)可能涉及多轮工具调用、等待授权和进程重启。首版要求单用户能在本地完成研究。未来多租户部署可能需要沙箱隔离、闲置挂起和集群调度。运行环境的生命周期与项目保存期限不同。

## 决策

研究业务通过 Runtime Provider 调用 TypeScript Agent Runtime。首个实现为 Local Provider。容器与 Agent Substrate 属于后续候选环境，采用条件见下文。

| 边界 | 职责 |
| --- | --- |
| ResearchOS 应用层 | 持有项目与运行标识，确认计划版本，控制授权、预算、状态转换与重试，持久化证据、报告和检查点 |
| Runtime Provider | 将业务运行映射到执行实例，创建、启动、报告状态、传递事件、取消与回收实例，声明可用恢复能力 |
| Agent Runtime | 调用 Claude Agent SDK，组织子 Agent 和工具，输出结构化成果、进度、用量与错误事件 |
| 执行基础设施 | 承载进程或沙箱，按环境能力提供资源、网络及隔离措施，管理环境快照 |

### 可验证的契约

1. 应用传入运行和任务标识、确认的计划版本、允许的工具范围、预算约束与成果位置。运行时按约束执行，受限调用经过应用授权及额度检查。
2. Provider 为每次执行尝试关联实例标识和尝试标识。事件包含稳定事件标识、运行标识、尝试标识及类型。应用校验并去重，过期尝试的迟到事件不能覆盖新进度，费用按实际调用标识核对。
3. 应用记录取消，Provider 停止派发新工作并报告最终状态。回收实例前保存成果或记录待核对项。重复取消和回收具有相同的最终效果。
4. Provider 声明环境挂起能力。本地实现可在安全边界保存进度后结束进程，恢复时创建新实例并从检查点续跑。支持快照的实现可优先恢复实例，随后核对业务状态、连接与权限。

### 恢复顺序

应用以持久化检查点确定已完成任务、待处理授权、已用额度及成果引用。可用的 SDK Session 用于恢复对话上下文，平台快照用于恢复进程和工作空间。会话或快照失效时，使用同一 Run ID 从已提交的业务进度重建上下文。结果未知的付费操作先对账，无法判定时等待处理。

## 取舍与备选

直接由业务服务启动 SDK 所需代码较少，但会把进程管理、会话和研究状态耦合在一起。Provider 方案增加事件映射和契约测试的成本，换取本地测试替身和替换部署环境的能力。首版只实现当前规格需要的操作，挂起与恢复随 007 验收。

未来验证 Agent Substrate 时，优先尝试一次 Research Run 对应一个 Actor，在其中运行主 Agent 和 SDK 子 Agent。它们共享工作空间和故障边界。若角色需要不同隔离策略或独立扩缩容，再评估按角色拆分 Actor 的通信和状态协调成本。

## 环境演进与验证条件

| 环境 | 进入下一步前需要的证据 |
| --- | --- |
| 本地进程 | 用固定样例验证调用、取消、故障、事件去重和检查点读回，保留基准用量与耗时 |
| OCI 容器 | 用同一组样例验证 SDK 子进程、文件访问、事件流、容器退出与成果留存 |
| Kubernetes 上的 Agent Substrate PoC | 核对目标版本集群要求。验证 Actor 创建与回收、网络与凭证注入、MCP 访问、等待审批时挂起及恢复、连接重建、快照丢失后的检查点恢复 |
| 生产部署评审 | 用代表性并发量比较隔离性、恢复耗时、故障恢复成功率、每次研究成本及运维负担，另立 ADR 确认选型 |

Agent Substrate 与本项目 TypeScript SDK 组合的实际兼容性待 PoC 验证。部署评审需记录测试版本、结果和已知限制。

## 参考

- [Agent Substrate 架构与 Actor 生命周期](https://github.com/agent-substrate/substrate/blob/main/docs/concepts/architecture.md)
- [集群安装条件](https://github.com/agent-substrate/substrate/blob/main/docs/guides/operator-install.md)
- [出站凭证注入](https://github.com/agent-substrate/substrate/blob/main/docs/guides/egress-credential-injection.md)
