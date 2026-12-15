# SPEC-001 技术设计 · 研究项目管理

v0.1 · Plan · [需求规格](spec.md) · [数据模型](data-model.md) · [HTTP 契约](contracts/projects.openapi.yaml) · [验证指南](quickstart.md)

## 交付目标

用户可在断开外网的本机创建草稿、补齐五项资料、跨重启找回项目、确认归档并查阅历史引用。所有操作都在本地完成。保存项目预算只记录日元上限。模型授权、扣费和研究计划由 SPEC-002 接手。

## 技术选型

| 边界 | 选择 | 决策依据与代价 |
| --- | --- | --- |
| 工程 | Node.js 24、pnpm 11 工作区、严格 TypeScript | 共享输入规则与类型。实施时固定运行时、包管理器及依赖版本，提交锁文件。 |
| 全栈应用 | TanStack Start（React）、TanStack Router、Vite | 一个应用内组织页面、表单和同源 JSON API。开发时使用 Start 的 Vite 插件，页面与 API 共用同一端口。 |
| 本地服务 | Start Server Routes、Nitro 的 Node.js 部署目标 | Nitro 打包服务端和静态资源。一个 Node.js 进程提供网页及 `/api`。开发和生产均绑定回环地址，校验 Host 和写请求来源。 |
| 数据 | SQLite 文件、Drizzle ORM、better-sqlite3、Drizzle Kit | 短事务可覆盖多窗口编辑、请求去重与归档，无需用户维护数据库服务。同步驱动会占用事件循环，事务内仅做本地短读写。 |
| 校验与测试 | Zod、Vitest、Playwright | 共享纯函数和输入校验，服务端独立复验。用真实临时数据库覆盖事务，用双页面覆盖并发行为。 |

选型依据和实施前兼容性检查见[技术调研](research.md)。

## 进程与模块

```text
apps/web/
  vite.config.ts           Start、Nitro、React 构建插件
  src/
    router.tsx             创建 TanStack Router 实例
    routes/
      __root.tsx           页面外壳
      projects/            列表、新建与详情页面
      api/                 项目 HTTP 路由与响应映射
    features/projects/     表单、编辑缓冲区、请求与重试
    server/                项目用例与数据库装配，限服务端使用
packages/
  projects/                领域值、输入校验、规划缺项计算、接口类型
  database/                Drizzle 表、版本化迁移、项目查询与事务写入
tests/
  e2e/                     本地应用重启、双窗口和失败恢复
```

浏览器与服务端共享 `packages/projects` 的纯规则和类型。数据库装配及项目用例放在 `*.server.ts`，入口引入 `@tanstack/react-start/server-only`。仅在服务端处理器内访问这些模块。服务启动时完成本地库迁移，开发及测试可覆盖数据目录。用户文件独立于构建输出。

```mermaid
flowchart LR
  UI[TanStack Router 页面] -->|命令与幂等键| API[Start Server Routes]
  API --> App[项目用例]
  UI --> Rules[共享字段规则]
  App --> Rules
  App --> Store[Drizzle 项目存储]
  Store --> DB[(SQLite)]
  API -->|提交成功回执| UI
  UI -->|按项目 ID 重读最新详情| API
```

## 路由与数据读取

项目 API 使用 `createFileRoute` 的 `server.handlers`。处理器从 Web Request 读取路径、查询参数、JSON 和幂等键，调用项目用例后按契约返回 JSON Response。三个路由文件承载[契约](contracts/projects.openapi.yaml)中的五项操作。

| 相对 `apps/web/src/routes/` 的文件 | 方法 | 操作 |
| --- | --- | --- |
| `api/projects.ts` | GET | `listProjects` |
| `api/projects.ts` | POST | `createProject` |
| `api/projects/$projectId.ts` | GET | `getProject` |
| `api/projects/$projectId.ts` | PUT | `updateProject` |
| `api/projects/$projectId/archive.ts` | POST | `archiveProject` |

项目页面采用 `ssr: false`，在浏览器执行 loader，通过相对路径请求同源 API。根路由负责页面外壳。列表将校验后的 `archived` 放入 `loaderDeps`，区分普通和归档结果。写入成功后使受影响的路由数据失效，按回执 ID 加载最新详情。提交结果未知时优先核对原请求，后台刷新不得覆盖编辑缓冲区。

## 用户路径

| 页面 | 行为与状态 | 需求 |
| --- | --- | --- |
| `/projects`、`/projects?archived=true` | 分开显示普通与归档列表。区分加载中、加载出错、成功为空和有结果。显示名称、主题、可区分的项目标识和更新时间。打开时只读，返回列表时刷新。 | FR-01、FR-02、FR-07 |
| `/projects/new` | 在页面缓冲区创建空表单。取消后返回列表，首次提交成功按回执中的 ID 替换当前路由。 | FR-01、FR-04、FR-06 |
| `/projects/$projectId` | 展示最近保存的值、缺项和历史引用。普通项目可进入编辑，归档项目只读。读取失败提供重试，项目不存在时提供返回列表入口。 | FR-03、FR-05、FR-07、FR-10 |
| 详情中的归档确认 | 先让用户保存、放弃修改或继续编辑。处理后以已保存详情打开弹窗，固定展示的项目 ID、名称与版本，说明只读后果。仅用该版本确认。发现更新时使旧确认失效，提示核对并重新打开弹窗。取消不写入。 | FR-08、FR-09、FR-10 |

### 表单与规划条件

- 进入编辑时固定同一份项目快照中的 ID、五项初始值与版本。编辑缓冲、后台最新详情和正在提交的命令各自独立。PUT 的 `expectedVersion` 取自编辑基准，归档的 `expectedVersion` 取自弹窗快照。
- 编辑或确认期间，loader 重读只更新供核对的详情。已知版本变化时本地拦截并提示冲突。若提交时才发现版本变化，服务端按原版本返回 409。用户核对后从最新快照重新建立完整基准，再编辑需要变动的字段。禁止给旧表单直接换上新版本号。
- 文本框允许内部换行。每次校验返回全部字段错误，定位首个错误并保留原文。预算按[金额规则](data-model.md)处理，使用标明“日元”的文本输入框，避免浏览器提前解析科学计数法。
- 已保存项目的缺项和规划资料状态由领域函数计算。编辑未保存、请求结果待核对或版本冲突期间，界面提示先完成保存或核对。未来 SPEC-002 按项目 ID 重新读取并校验版本、归档状态和预算，单独取得授权。
- 有未保存修改时，TanStack Router 的 `useBlocker` 配合 `withResolver` 提供继续编辑和放弃修改选项，`enableBeforeUnload` 控制刷新与关页提示。保存后先清除修改标记再跳转。遇到版本冲突，保留本地输入，展示服务器当前值。用户基于最新版重新编辑后才生成新命令。若已归档，保留待核对文本并切换到只读状态。

### 写入与恢复

1. 一次提交生成一个 UUID 幂等键，固定操作、目标、内容和基准版本。在等待结果时合并双击。主动新建同名项目使用新键。
2. 在发送前将待核对命令暂存于当前标签页的 `sessionStorage`，用于刷新后恢复。存储不可用时保留页面内副本并告知用户刷新风险。请求期间锁定对应表单。
3. 收到并校验成功回执后，先记录回执中的项目 ID 和版本，结束写入待核对状态，再读取最新详情。读取失败时保留成功状态和项目 ID，重试只发送详情 GET。即使读取响应无法解析，也不能再次提交已确认的写入。
4. 依照 [OpenAPI](contracts/projects.openapi.yaml) 按操作、HTTP 状态和响应体联合校验。已确认失败时保留输入与保存基准。写入超时、响应丢失、状态与错误码不匹配、响应体无效或返回 `RESULT_UNKNOWN` 时显示“待核对”。结果明确前保留原键和原命令，核对时原样重放。重放旧命令后仍按 ID 读取最新详情。
5. API 记录操作、项目 ID、请求标识、结果、错误类别和耗时。日志排除名称、主题、目标、范围和请求正文。无外部模型、搜索、遥测或远程静态资源依赖。

## 宪法检查与验证入口

| [原则](../../.specify/memory/constitution.md) | 落实方式 | 验证 |
| --- | --- | --- |
| P-01 | 规格、数据设计和接口共同约束后续任务 | [验收矩阵](quickstart.md)逐项对应 FR、AC |
| P-02、P-09 | 仅保留已有成果引用，本版没有生成主张或调整 Agent 行为 | AC-11 验证关联，Agent 评测从 002 开始 |
| P-03、P-06 | 记录预算与申请规划授权分开，零外部计费 | AC-04 至 AC-06、AC-11，全部场景检查外部请求 |
| P-04、P-05 | 最小日志、原子回执、错误分类、冲突保护 | AC-03、AC-08 至 AC-12，检查重放与日志内容 |
| P-07、P-08 | 严格类型、输入与返回值校验、离线测试 | 类型检查、契约样例、真实临时库、浏览器验收 |
| P-11 | 统一 Prettier、ESLint 和依赖边界规则 | `pnpm verify` 及 `tests/lint.test.mjs` |
| P-10 | 项目 ID 与数据库独立于运行时、会话、沙箱 | AC-01、AC-04、AC-11 跨重启重读，遵循 [ADR-001](../../docs/architecture/decisions/ADR-001-agent-runtime-abstraction.md) |

本设计覆盖 MVP-01。[实施任务](tasks.md)列出前置依赖、涉及文件、完成条件和验收映射。实施后按验证矩阵记录结果。
