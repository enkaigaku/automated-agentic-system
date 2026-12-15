# SPEC-001 · 研究项目管理实施任务

v0.1 · Tasks · [需求规格](spec.md) · [技术设计](plan.md) · [数据模型](data-model.md) · [OpenAPI](contracts/projects.openapi.yaml) · [验收矩阵](quickstart.md)

交付目标为 MVP-01。用户在本机保存选题、补充日元预算和研究范围、跨重启继续编辑，并能只读查阅归档成果。全部流程离线执行，模型请求和费用均为零。

2026-12-15 已完成 26 项任务。各项结果和故障恢复证据见[验证指南](quickstart.md#结果记录)。

## 执行约定

- 本清单按依赖排序。每项列出直接前置任务、主要文件、需求和验收编号。路径从仓库根目录起算，花括号表示同一目录下的多个文件。编号均指向本规格。
- `[P]` 表示前置完成后可与其他独立任务并行。共用文件的改动依次合并。先完成 Analyze，再开始 T001。实施时逐项验证完成条件、记录证据后勾选。
- 工程和公共能力列出代表性验收场景。末尾的索引列出每个场景的主要实现与验证任务，完整预期以验收矩阵为准。

## 1. 工程与离线运行基础

- [x] T001 建立工作区和命令入口
  - 依赖：无。关联：FR-01、FR-07 / AC-01、AC-08。
  - 文件：`package.json`、`pnpm-workspace.yaml`、`pnpm-lock.yaml`、`tsconfig.base.json`、`apps/web/package.json`、`packages/{projects,database}/package.json`。
  - 完成条件：固定 Node.js 24、pnpm 11 与验证过的依赖版本，启用严格 TypeScript。全新目录可按锁文件安装并加载 better-sqlite3。根脚本提供 typecheck、test、build、test:e2e 入口。

- [x] T002 [P] 配置 TanStack Start 本地应用
  - 依赖：T001。关联：FR-01、FR-02 / AC-01、AC-04。
  - 文件：`apps/web/vite.config.ts`、`apps/web/src/router.tsx`、`apps/web/src/routes/__root.tsx`、`apps/web/src/app.css`。
  - 完成条件：Start、Vite、React 和 Nitro 的 Node.js 构建可启动。开发和构建产物均监听 `127.0.0.1`，页面外壳和静态资源从本机加载。

- [x] T003 [P] 定义项目输入、响应和领域规则
  - 依赖：T001。关联：FR-04、FR-05、FR-07、FR-10 / AC-02、AC-03、AC-05、AC-06、AC-11。
  - 文件：`packages/projects/src/{contracts,fields,budget}.ts`。
  - 完成条件：用严格 Zod 结构校验请求、回执、项目和错误，按操作与状态校验错误码。名称、主题必填，文本保留内部换行，目标和范围可清空。转换全角数字后先识别负整数的范围错误，再按数据模型校验格式和金额。从已保存字段及归档状态派生缺项和规划资格。

- [x] T004 [P] 建立项目、回执和成果引用表
  - 依赖：T001。关联：FR-02、FR-06、FR-10 / AC-03、AC-04、AC-11。
  - 文件：`packages/database/drizzle.config.ts`、`packages/database/src/schema.ts`、`packages/database/drizzle/`。
  - 完成条件：生成并检查初始迁移，覆盖三表、外键、金额范围、版本、归档时间、回执唯一性及列表排序索引。同名项目可以独立保存。

- [x] T005 实现数据库初始化和重启恢复
  - 依赖：T004。关联：FR-01、FR-07、FR-10 / AC-01、AC-09、AC-11。
  - 文件：`packages/database/src/{open,read-project.test}.ts`。
  - 完成条件：默认使用 `~/.research-os/projects.sqlite`，支持测试目录覆盖。每连接启用外键和有界等待。临时库可迁移、关闭并重开，重复启动保留数据。迁移失败时报告错误并保留原库。

- [x] T006 [P] 验证共享校验规则
  - 依赖：T003。关联：FR-01、FR-04、FR-05 / AC-01、AC-02、AC-05、AC-06。
  - 文件：`packages/projects/src/{fields,budget}.test.ts`。
  - 完成条件：逐项复用规格中的金额样例，验证全角数字、空值、千分组、整数边界和无效格式。单独断言 `-1` 为范围错误，`1.00` 和 `50,00` 为格式错误。断言所有字段错误一次返回、三个缺项顺序稳定、已归档项目不能申请规划。

## 2. 持久化与同源接口

- [x] T007 [P] 实现带成功回执的写事务
  - 依赖：T003、T005。关联：FR-02、FR-03、FR-06、FR-07、FR-08、FR-09、FR-10 / AC-03、AC-08、AC-10、AC-11、AC-12。
  - 文件：`packages/database/src/write-project.ts`。
  - 完成条件：创建、修改、归档使用短同步 `BEGIN IMMEDIATE` 事务。按规范化命令摘要先查回执，再检查存在性、版本及归档状态。修改和归档按版本条件更新一行。项目与回执共同提交或回滚，同键异命令返回 `KEY_REUSED`。

- [x] T008 [P] 实现列表及详情读取
  - 依赖：T003、T005。关联：FR-02、FR-05、FR-07、FR-10 / AC-01、AC-04、AC-09、AC-11。
  - 文件：`packages/database/src/read-project.ts`。
  - 完成条件：按归档属性分组，按修改时间倒序及 ID 升序稳定排序。详情与成果引用共享读快照。查询不改变时间或版本，区分空列表、未找到和读取故障。

- [x] T009 [P] 验证真实 SQLite 事务及双连接行为
  - 依赖：T007、T008。关联：FR-02、FR-03、FR-06、FR-07、FR-08、FR-09、FR-10 / AC-03、AC-04、AC-08、AC-10、AC-11、AC-12。
  - 文件：`packages/database/src/{read-project,write-project}.test.ts`。
  - 完成条件：临时文件库采用 AC-04 的两组固定时钟，断言严格较晚优先、同毫秒 ID 升序及重开顺序。覆盖同键重放与误用、两连接竞争、归档与修改互相抢先。对三种写入在回执落库前注入故障，查验无部分提交。重开后能读到最新版本、历史回执和原成果引用。

- [x] T010 装配本地库和项目用例
  - 依赖：T002、T007、T008。关联：FR-03、FR-04、FR-05、FR-07 / AC-04、AC-05、AC-06、AC-08。
  - 文件：`apps/web/src/server/{database,projects}.server.ts`、`apps/web/src/server.ts`。
  - 完成条件：在服务端模块引入 `@tanstack/react-start/server-only`，请求处理前完成迁移。用例复验字段、转换时间及成果引用、计算规划缺项，区分已回滚和结果未知。可注入临时库，保存不产生授权或费用。

- [x] T011 定义 Server Routes 共享 HTTP 处理
  - 依赖：T010。关联：FR-04、FR-06、FR-07、FR-08 / AC-02、AC-03、AC-08、AC-09、AC-10。
  - 文件：`apps/web/src/server/project-http.server.ts`。
  - 完成条件：校验 Host、写请求来源、路径、查询参数、JSON 和幂等键。按操作和状态映射 400、404、409、422、503。创建仅可返回 KEY_REUSED 冲突，读写分用各自的 503 错误码。日志包含操作、项目和请求标识、耗时、结果及错误类别，排除请求正文和研究内容。

- [x] T012 接通五个项目操作
  - 依赖：T011。关联：FR-01、FR-02、FR-03、FR-06、FR-09、FR-10 / AC-01、AC-03、AC-04、AC-11。
  - 文件：`apps/web/src/routes/api/projects.ts`、`apps/web/src/routes/api/projects/$projectId.ts`、`apps/web/src/routes/api/projects/$projectId/archive.ts`。
  - 完成条件：在 `server.handlers` 映射 GET `listProjects`、POST `createProject`、GET `getProject`、PUT `updateProject`、POST `archiveProject`。写成功返回原始提交回执，按 ID 读取当前详情。

- [x] T013 [P] 验证 HTTP 契约与日志
  - 依赖：T012。关联：FR-04、FR-05、FR-06、FR-07、FR-08、FR-10 / AC-02、AC-03、AC-06、AC-08、AC-09、AC-10、AC-11、AC-12。
  - 文件：`apps/web/src/server/project-http.test.ts`、`specs/001-project-management/contracts/projects.openapi.yaml`（校验依据）。
  - 完成条件：对照五项操作的请求、响应和错误码，验证非法结构与字段错误、缺失键、原键重放、版本冲突、只读、存储故障、来源限制和日志脱敏。直接请求绕过浏览器表单时也必须校验输入。 覆盖各状态的合法组合，拒绝 AC-03 的三个反例及缺少 fields 的 INVALID_FIELDS。对 AC-06 断言范围和格式两类字段提示。

## 3. US-01 · 保存选题并在重启后找回

- [x] T014 [P] 建立浏览器端项目请求和重读逻辑
  - 依赖：T002、T003。关联：FR-02、FR-03、FR-06、FR-07、FR-10 / AC-01、AC-03、AC-04、AC-09。
  - 文件：`apps/web/src/features/projects/{api,api.test}.ts`。
  - 完成条件：按操作、状态与响应体校验同源 API。无法识别的写入结果转待核对。收到有效回执后保留项目 ID，刷新列表并重读详情。重读失败只重试 GET，不再提交写入。

- [x] T015 实现客户端的幂等提交和待核对恢复
  - 依赖：T014。关联：FR-06、FR-07 / AC-03、AC-08、AC-10、AC-11。
  - 文件：`apps/web/src/features/projects/{submission,submission.test}.ts`。
  - 完成条件：为每次主动提交固定 UUID、内容和版本，合并双击。请求前暂存至当前标签页的 `sessionStorage`。刷新、超时、响应丢失、无效写响应或 RESULT_UNKNOWN 时用原键原命令核对。收到有效成功回执便清除待核对写命令，随后读取故障不得恢复该命令。暂存不可用时保留内存副本并告知刷新风险。

- [x] T016 [P] 建立离线浏览器测试环境
  - 依赖：T012。关联：FR-01、FR-06、FR-07 / AC-01、AC-03、AC-08、AC-09。
  - 文件：`playwright.config.ts`、`tests/e2e/fixtures.ts`、`tests/e2e/offline.mjs`。
  - 完成条件：每个场景使用临时目录和构建产物，支持同目录重启、预置引用、拦截响应及双窗口。移除模型凭证，阻止并记录外连，结束后清理测试进程与临时数据。生产路由不暴露故障开关。

- [x] T017 实现项目列表与详情读取
  - 依赖：T012、T014。关联：FR-01、FR-02、FR-05、FR-07、FR-10 / AC-01、AC-04、AC-09、AC-11。
  - 文件：`apps/web/src/features/projects/Common.tsx`、`apps/web/src/routes/projects/index.tsx`、`apps/web/src/routes/projects/$projectId.tsx`。
  - 完成条件：采用 `ssr: false` 和浏览器 loader，校验 `archived` 并纳入 `loaderDeps`。列表展示标识、名称、主题和修改时间。详情展示保存值、缺项与引用。能分别处理加载中、空列表、读取失败、未找到和归档只读。

- [x] T018 实现新建与共用表单
  - 依赖：T015、T017。关联：FR-01、FR-02、FR-04、FR-05、FR-06、FR-07 / AC-01、AC-02、AC-03、AC-06、AC-08。
  - 文件：`apps/web/src/routes/projects/new.tsx`、`apps/web/src/features/projects/{ProjectForm,ProjectPage}.tsx`。
  - 完成条件：取消不创建项目。名称、主题必填，日元文本框默认空白。展示全部错误，定位首个错误并保留输入。提交期间锁定表单，成功后替换为详情路由，明确失败可重试，同名新建使用新键。

- [x] T019 验证首次保存与找回
  - 依赖：T016、T018。关联：FR-01、FR-02、FR-04、FR-06、FR-07、FR-10 / AC-01、AC-02、AC-03、AC-09。
  - 文件：`tests/e2e/create-project.spec.ts`。
  - 完成条件：逐项跑通取消、最小草稿跨重启、空白必填、双击丢回执后刷新重试、主动同名新建、读取失败恢复和不存在的项目。断言项目数、标识、缺项及回执数。 分别注入 AC-03 的三组无效响应并检查原键重试。另测创建回执有效、首次详情 GET 失败，重试仅查询该 ID，全程创建 POST 恰好一次。

## 4. US-02 · 补齐研究资料并处理冲突

- [x] T020 接通编辑、主动保存与离开确认
  - 依赖：T018。关联：FR-02、FR-03、FR-04、FR-05、FR-07、FR-08 / AC-04、AC-05、AC-06、AC-07、AC-08、AC-10。
  - 文件：`apps/web/src/routes/projects/$projectId.tsx`、`apps/web/src/features/projects/{ProjectForm,ProjectPage}.tsx`。
  - 完成条件：进入编辑时固定项目 ID、五项初始值及版本，提交的 `expectedVersion` 始终取自该基准。后台刷新只更新供核对的详情。清空预算可保存，清空主题会保留输入并阻止提交。用 `useBlocker`、`withResolver` 和 `enableBeforeUnload` 处理离开与刷新。保存成功先清除修改标记再跳转。

- [x] T021 处理跨窗口版本冲突
  - 依赖：T020。关联：FR-03、FR-06、FR-08、FR-10 / AC-10、AC-12。
  - 文件：`apps/web/src/features/projects/{ProjectForm,ProjectPage}.tsx`、`apps/web/src/routes/projects/$projectId.tsx`。
  - 完成条件：后台重读和冲突均保留输入与原基准。已知过期时本地拦截，收到 409 时重读并提示核对。核对后以新版完整快照重新编辑，生成新键。若已归档，保留可核对文本并切换只读，禁止再次提交。

- [x] T022 验证编辑、计价和冲突恢复
  - 依赖：T016、T021。关联：FR-02、FR-03、FR-04、FR-05、FR-06、FR-07、FR-08 / AC-04、AC-05、AC-06、AC-08、AC-10。
  - 文件：`tests/e2e/{edit-project,project-conflict}.spec.ts`。
  - 完成条件：按 AC-04 验证严格较晚和同毫秒两种重启顺序，按 AC-06 核对五项回读、清空和全部金额样例的错误类别。新建和修改均模拟失败重试。按 AC-10 触发乙后台重读，验证旧表单不能携 v2 写入。核对后只改名称，再重放甲的原请求，预算仍为 5,000 日元。

## 5. US-03 · 归档和历史查阅

- [x] T023 接通归档确认与只读状态
  - 依赖：T021。关联：FR-03、FR-06、FR-07、FR-08、FR-09、FR-10 / AC-07、AC-11、AC-12。
  - 文件：`apps/web/src/features/projects/{ArchiveProject,ProjectPage}.tsx`、`apps/web/src/routes/projects/$projectId.tsx`。
  - 完成条件：先处理未保存修改，再展示名称、标识、版本和只读后果。取消不写入，确认只使用弹窗打开时的版本。已知版本变化时拦截旧确认，失败能核对或重试。成功后同步两类列表和详情，保留引用。版本冲突须重新核对并确认。

- [x] T024 验证归档、重试与竞争顺序
  - 依赖：T016、T023。关联：FR-03、FR-06、FR-07、FR-08、FR-09、FR-10 / AC-07、AC-11、AC-12。
  - 文件：`tests/e2e/archive-project.spec.ts`。
  - 完成条件：验证继续编辑、放弃修改后取消归档、确认失败、重试与重放。重启后从原链接及归档列表检查只读、历史引用和规划资格。覆盖归档先提交与编辑先提交两种情形。 在弹窗打开后触发另一窗口更新及后台重读，断言旧确认不会提交新版，须重新核对并确认。

## 6. 交付验证

- [x] T025 验证全栈构建与离线边界
  - 依赖：T013、T016、T023。关联：FR-01、FR-02、FR-07、FR-10 / AC-01、AC-04、AC-09、AC-11。
  - 文件：`apps/web/vite.config.ts`、`apps/web/scripts/copy-migrations.mjs`、`tests/e2e/local-build.spec.ts`。
  - 完成条件：对照验证指南检查开发和生产的五个操作、409 与 422 JSON 响应、直接访问和刷新。跨工作目录重启仍加载原生驱动、迁移及同一项目库。客户端依赖图无数据库模块，所有资源来自本机。

- [x] T026 汇总离线验收证据
  - 依赖：T006、T009、T019、T022、T024、T025。关联：FR-01 至 FR-10 / AC-01 至 AC-12。
  - 文件：`specs/001-project-management/quickstart.md` 的结果记录区、`specs/001-project-management/tasks.md`。
  - 完成条件：依次执行 `pnpm typecheck`、`pnpm test`、`pnpm build`、`pnpm test:e2e`。逐项记录构建版本、场景、测试、结果和失败重试证据。确认模型调用及费用均为零。失败项保持开放。

## 验收追溯索引

| 场景 | 需求 | 主要实现 | 验证任务 |
| --- | --- | --- | --- |
| AC-01 | FR-01、FR-02、FR-04 | T005、T008、T017、T018 | T006、T019、T025 |
| AC-02 | FR-01、FR-04 | T003、T011、T018 | T006、T013、T019 |
| AC-03 | FR-02、FR-06、FR-07 | T003、T007、T011、T014、T015、T018 | T009、T013、T019 |
| AC-04 | FR-02、FR-03、FR-05 | T008、T010、T017、T020 | T009、T022、T025 |
| AC-05 | FR-03、FR-04、FR-05 | T003、T010、T020 | T006、T022 |
| AC-06 | FR-04、FR-05 | T003、T010、T018、T020 | T006、T013、T022 |
| AC-07 | FR-03、FR-09 | T020、T023 | T024 |
| AC-08 | FR-03、FR-07 | T007、T015、T018、T020 | T009、T013、T022 |
| AC-09 | FR-07、FR-10 | T008、T014、T017 | T013、T019、T025 |
| AC-10 | FR-06、FR-08 | T007、T015、T020、T021 | T009、T013、T022 |
| AC-11 | FR-06、FR-07、FR-09、FR-10 | T007、T008、T017、T023 | T009、T013、T024、T025 |
| AC-12 | FR-08、FR-09、FR-10 | T007、T021、T023 | T009、T013、T024 |
