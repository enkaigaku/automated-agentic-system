# ResearchOS 架构概览

当前采用 TypeScript 模块化单体。用户在本机浏览器操作，TanStack Start 在同一应用中承载 React 页面与同源 Server Routes。Vite 负责开发与构建，Nitro 提供生产 Node.js 入口。图中虚线表示需要额外验证和授权的能力。

```mermaid
flowchart TD
  subgraph Browser[浏览器]
    UI[React 与 TanStack Router] --> Client[表单与待核对请求]
  end
  subgraph Node[本机 Node.js]
    HTTP[apps/web<br/>同源路由与服务端入口] --> DB[packages/database<br/>事务与回执]
    HTTP --> Run[按计划版本核对研究授权]
    Run --> DB
    Run --> Search[本地检索或授权的公开来源]
    Search -.->|显式选择工具及检索词| Learn[Microsoft Learn MCP]
    Search -.->|显式选择语言及检索词| Wiki[维基百科]
    HTTP --> Worker[按项目调度的规划任务]
    Worker --> DB
    DB --> Projects[packages/projects<br/>项目校验]
    DB --> Plan[packages/planning<br/>规划契约与费用规则]
    Worker --> Runtime[packages/agent-runtime<br/>本地适配器]
    Runtime --> Plan
  end
  Client -->|HTTP| HTTP
  DB -->|Drizzle 与 better-sqlite3| Store[(本地 SQLite)]
  Worker -->|仅开发时选择 Mock| Mock[固定模拟结果与用量]
  DB -->|Mock 模式| MockDB[(独立模拟库)]
  Runtime --> Child[Bubblewrap 内的 SDK 和回环服务]
  Child -->|管道，临时令牌仅在隔离区| Gateway[宿主转发与计量]
  Gateway -->|逐笔许可与终局回调| DB
  Gateway -.->|配置验收后逐次授权，宿主注入 API Key| Provider[Anthropic Messages]
```

箭头概括调用关系。具体导入限制见 [ESLint](../../eslint.config.mjs)。浏览器可使用共享校验，写入仍由服务端核对。浏览器不能直接访问数据库、模型凭证或运行时。服务端从持久化记录判断能否派发，模型返回的内容需要经过结构与业务校验，不能决定扣费或授予执行权限。

[项目管理](../../specs/001-project-management/plan.md)完全离线。[研究规划](../../specs/002-research-planning/plan.md)通过 Provider 接口隔离 SDK。[本机通道](../../specs/002-research-planning/002a-api-key/quickstart.md)仅允许宿主向固定目标转发。该转发限制只适用于规划模型。研究执行默认离线检索摘录，经用户逐次选择后服务端另行直连指定的维基百科 HTTPS 站点，不使用模型网关或密钥。网络需允许相应站点，代理环境请另行验证 Node fetch 的连通性。规划未配置时默认关闭。进程隔离和凭证检查均通过后仍需逐次授权。未来采用 Agent Substrate 或 Kubernetes 的评审条件见 [ADR-001](decisions/ADR-001-agent-runtime-abstraction.md)，当前无需集群。

[按模块查看源码和测试](module-map.md) · [追踪一次操作](data-flow.md) · [回到入门路线](../onboarding/README.md)

## 研究角色与权限

```mermaid
flowchart LR
    Plan[已确认的规划] --> Queue[事务领取任务与费用检查]
    Queue --> A[调研实例 A]
    Queue --> B[可选调研实例 B]
    A --> Save[采集检查点]
    B --> Save
    Save --> Verify[逐题核查]
    Verify --> Write[带引用的报告]
```

[双路调研与恢复](../../specs/010-multi-agent/plan.md)使用独立尝试标识。一个进程内默认串行，勾选并行时固定启动两条异步调研循环。检索调用位于调研循环中。核查和写作复用原有本地报告函数，模型只参与规划。图中分工表示调用顺序，没有独立模型进程或角色级安全隔离。新增模型角色或收费来源需要另行准入。
