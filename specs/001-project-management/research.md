# SPEC-001 技术调研

[技术设计](plan.md) · [数据模型](data-model.md)

## 为什么采用 TanStack Start

SPEC-001 的用户界面和项目 API 都只服务于本地工作空间。采用 TanStack Start 后，React 页面与服务端处理器放在同一应用，开发和发布各自只需一个服务入口。项目用例保留在服务端模块，后续 Agent Runtime 仍按 [ADR-001](../../docs/architecture/decisions/ADR-001-agent-runtime-abstraction.md) 独立演进。

五个项目操作已经约定 HTTP 方法、状态码、`Idempotency-Key` 及 OpenAPI 结构。采用 Server Routes 可直接读写这些协议字段，并让浏览器与契约测试使用同一条路径。每个操作只实现一个 HTTP 入口，避免再以 `createServerFn` 暴露一套重复的写入逻辑。[Server Routes](https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/server-routes.md)

Start 的路由 loader 默认会在首次服务端渲染与浏览器导航两种环境中运行。项目页面选择客户端加载，在浏览器统一发出同源请求并访问标签页存储。代价是首次打开需要等脚本加载后才能看到项目数据。数据库模块由服务端导入保护隔离。[执行模型](https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/execution-model.md) · [选择性 SSR](https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/selective-ssr.md) · [模块边界](https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/import-protection.md) · [导航拦截](https://github.com/TanStack/router/blob/main/docs/router/guide/navigation-blocking.md)

Vite 构建采用官方文档中的 Nitro 集成。初始化时锁定经过验证的 Start、Router、Vite 和 Nitro 组合。生产构建需验证 Node.js 可以加载 better-sqlite3 的原生二进制文件并读取迁移文件，尤其要从全新的工作目录启动一次。[Node.js 部署指南](https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/hosting.md)

## 为什么由本地服务持有数据

研究项目以后还会被服务端规划、预算与证据模块使用。SQLite 文件支持多个窗口共享同一份项目数据，也让后续执行进程能通过业务接口读取已提交的状态。若将项目只放在浏览器存储中，后续模块需要额外的同步协议。单用户阶段的写入量小，SQLite 的单写者限制可通过短事务和有界等待处理。

## 为什么使用 Drizzle 与 better-sqlite3

AC-03、AC-10 和 AC-12 要求先核对幂等键，再检查版本并提交写入。SQLite 的普通延迟事务可能在读完后升级写锁时失败。写用例显式选择 `immediate`，读用例继续使用普通查询。Drizzle 的 better-sqlite3 适配器将事务行为传给原生驱动，事务回调必须同步执行。[SQLite 事务语义](https://www.sqlite.org/lang_transaction.html) · [Drizzle 适配器](https://github.com/drizzle-team/drizzle-orm/blob/main/drizzle-orm/src/better-sqlite3/session.ts)

当前工作区提供 Node.js 24 和 pnpm 11。查阅的 better-sqlite3 主分支要求 Node.js 22 及以上。驱动包含原生模块，具体发布版本、目标平台预编译包及 pnpm 的构建许可需要在工程初始化时验证。用临时文件完成建表、事务回滚和跨进程重开后再锁定版本。[驱动包声明](https://github.com/WiseLibs/better-sqlite3/blob/master/package.json)

## 为什么请求中的金额使用文本

用户输入 `1.00` 必须被拒绝，而数字解析后它与 `1` 无法区分。表单保留原文，HTTP 写入采用字符串，存储与响应采用可空整数。Server Routes 解析 JSON 后使用严格的 Zod 对象校验，拒绝多余字段、缺失键和类型错误。无效 JSON 或结构错误返回 400，业务校验失败返回 422 和全部字段问题。

## 接口维护方式

[OpenAPI 契约](contracts/projects.openapi.yaml)定义外部结构与错误语义。实现阶段用同一批有效和无效样例对照契约、共享校验与实际 HTTP 返回。分组数字、去除空白和跨字段规则由领域测试验证。日期由服务端生成，金额以 JPY 存储。涉及模型费用的换算与预留在 SPEC-002 设计。
