# SPEC-002 · 规划能力调查

2026-12-18 · [设计](plan.md) · [Agent 行为](agent.md) · [证据与验收](quickstart.md)

## 结论

可以实现本地规划流程、可替换的运行环境和离线验证。2026-12-18 采用方案 B，撤销对单次最终费用的硬上限要求。SDK 估算可触发停止，不能作为实际账单。Claude Max 的认证适用性与普通直连 API 的逐次核对能力仍待验证。**真实生成默认不可用**，页面展示具体缺项。仍可管理项目、查看历史、离线编辑适用计划。测试替身只能用于显式测试环境，不能在真实生成失败时悄悄生成样例。

| 已核实的事实与来源 | 对本项目的决定 |
| --- | --- |
| [Anthropic 认证与合规](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use)区分终端用户在原版 Claude Code 自行登录与开发者在自己的产品中提供登录或代用订阅。开发者集成建议使用 Claude Console API Key 或支持的云服务。 | 不读取本机登录态，不接收 Claude.ai OAuth，不使用审查工作流的 secret。已有 Max 订阅、credit 或 PR 成功记录都不能证明研究应用有可用额度。保留订阅折算业务规则及测试，当前不启用 Max 接入。 |
| [SDK 费用跟踪](https://platform.claude.com/docs/en/agent-sdk/cost-tracking)明确 total_cost_usd、costUSD 为客户端估算。超预算错误的 usage 可能漏掉触发越限的响应。 | 估算仅供监控和提前停止。逐次账单需要能关联本次调用的最终计费证据。订阅须有完整、去重的最终分类用量。均不可由模型填写。 |
| [TypeScript SDK 类型](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk/v/0.3.352)中 maxBudgetUsd 在超过预算时停止，maxTurns 限制对话轮次。[结构化输出](https://platform.claude.com/docs/en/agent-sdk/structured-outputs)可能多次调用 StructuredOutput，success 仍须检查 is_error 和 structured_output。 | 设置 SDK 美元预算和最大轮次，监测整次 query 的累计成本，覆盖重试、辅助调用与缓存。明确披露一次查询可能包含多次推理。 |
| [Usage and Cost Analytics API](https://platform.claude.com/docs/en/manage-claude/usage-cost-analytics-api)按时间及维度聚合，数据可能延迟。金额还有折扣、抵扣前后口径差异。 | 不能把组织总额变化归给某个项目，禁止将未返回数据当作零费用。不为此索取组织管理密钥。 |
| [LLM 网关](https://code.claude.com/docs/en/llm-gateway)支持自定义服务地址和集中管控。文档没有为特定部署证明请求硬限额或最终账单。 | 候选为用户自有、受支持的计费通道配合受控网关。仅设置 ANTHROPIC_BASE_URL 无法证明不存在其他出口。 |

## 复核范围

查阅官方文档，下载 npm 发布包 0.3.352 并按 registry 的 SHA-512 校验。只读 sdk.d.ts 的 Options、结果类型和 package 元数据，未执行包。Node.js 24 满足声明的 >=18.14.0，Zod 4 与当前工作区一致。实现时检查其他 peer、平台二进制、pnpm 锁文件、Nitro 外置和 Node 启动路径。该版本是候选基线，未验证 SDK 实际运行。新版本须重做探针。

## 2026-12-20 离线探针复验

在 Linux x64 和 Node 24.22.3 上锁定 SDK 及同版 CLI 0.3.352。SDK 仅为 agent-runtime 开发依赖。用 `pnpm sdk:probe` 在 Bubblewrap 中创建独立网络、进程和文件视图。仅开放内部回环，输入合成，使用空工作目录及 HOME。未读取用户登录态，未进行真实认证或模型调用。

CLI 在加载正式结构时拒绝 JSON Schema 2020-12 的元模式 URI。适配层只删除发送副本中的 `$schema`，其余结构与原文件逐项比对，仍以正式契约和严格 Zod 约束验收。此处理仅适用于当前使用的公共关键字，升级契约时重跑六组探针。

一次 query 中首次结构不合法可触发第二次 Messages 请求。500 也会隐式重试。监控中断后，即便已请求 abort，仍观察到流式请求回退为非流式尝试。模拟网关在转发前关闭许可，拒绝了该尝试。不能仅以 SDK 返回或 abort 作为费用终局或出口已关闭的证明。具体计数见[验证记录](quickstart.md)。

## 真实调用的准入证据

在独立的测试环境依次验证，每项记录供应方、账号计价方式、配置版本、有效期、实验结果和脱敏证据。缺一项拒绝报价，禁止降级到更贵的路径。

1. 认证方式明确获准用于该应用。运行实例仅有本次查询所需的临时权限。密钥由服务端或受控网关持有。订阅还须证明不会转入额外用量计费。
2. 用本地假上游记录完整出站序列，验证 SDK 的启动、输出收尾和失败重试。核对进程只达受控出口，不能读用户配置或项目文件。按[运行约束](agent.md)验证累计估算可观测，阈值命中后停止新增派发并请求中止。记录中止前后已经发出的推理与最终费用。无需证明在途响应绝不超额。
3. 供应方或受控网关必须给出稳定调用 ID、可验证最终记录、掉线后只读查询及完结标志。按账单模式必须能取得用户实际应付的逐次金额，订阅模式必须能核实完整分类用量。展示一次失败计费、延迟到账和重复送达的核对证据。
4. 真实联网探针需另行明确允许的数据、途径、软上限及可能超支的风险。若不能满足前三项，不得用真实用户请求试探。未通过时保留阻断原因和离线成果，不能宣布线上 MVP-02 已验收。

## 工程取舍

沿用 TanStack Start Server Routes、Drizzle、SQLite。新增独立的规划记录与回执，避免复用每个项目版本仅容纳一张回执的 project_receipts。采用短事务和可恢复的本地派发记录，网络等待期间不持有 SQLite 写锁。只在本机运行单一派发者，不引入集群、外部队列或跨会话 Agent 恢复。
