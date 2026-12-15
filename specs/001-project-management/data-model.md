# SPEC-001 数据模型与一致性

[技术设计](plan.md) · [HTTP 契约](contracts/projects.openapi.yaml) · [验收矩阵](quickstart.md)

## 存储与生命周期

本地库默认位于用户主目录下的 `.research-os/projects.sqlite`。服务启动时创建数据目录、打开数据库、在每个连接启用外键并设置有限的繁忙等待时间。按序执行已提交的 Drizzle 迁移，成功后再接受请求。已有库无法读取或迁移时显示启动错误，保留原库。测试使用独立临时目录。

首次保存创建一个版本为 1 的草稿。草稿可多次修改，归档后只读。项目名称及主题允许重复。归档只更新项目行，成果引用和历史回执都跟随稳定的项目 ID 保留。

### SQLite 约束原型

以下 SQL 供验证设计使用。实施时由 Drizzle 定义表和版本化迁移，迁移测试复核下列约束。

```sql
CREATE TABLE projects (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  topic TEXT NOT NULL CHECK (length(trim(topic)) > 0),
  objective TEXT CHECK (objective IS NULL OR length(trim(objective)) > 0),
  scope TEXT CHECK (scope IS NULL OR length(trim(scope)) > 0),
  budget_jpy INTEGER CHECK (
    budget_jpy IS NULL OR
    (typeof(budget_jpy) = 'integer' AND budget_jpy BETWEEN 1 AND 999999999)
  ),
  version INTEGER NOT NULL CHECK (version >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  archived_at INTEGER CHECK (archived_at IS NULL OR archived_at = updated_at)
);

CREATE INDEX projects_list
  ON projects ((archived_at IS NOT NULL), updated_at DESC, id ASC);

CREATE TABLE project_receipts (
  request_id TEXT PRIMARY KEY NOT NULL,
  command_hash TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id),
  committed_version INTEGER NOT NULL CHECK (committed_version >= 1),
  UNIQUE (project_id, committed_version)
);

CREATE TABLE project_artifact_refs (
  project_id TEXT NOT NULL REFERENCES projects(id),
  artifact_id TEXT NOT NULL,
  label TEXT NOT NULL,
  PRIMARY KEY (project_id, artifact_id)
);
```

- 服务端生成项目 UUID。时间存为 UTC Unix 毫秒，API 输出 UTC ISO 8601 字符串。创建时使用当前时间。修改或归档取当前时间与该项目上次修改时间加一毫秒的较大值。不同项目允许同一时间戳。查询按 `(archived_at IS NOT NULL) = ?` 分组，绑定 0 或 1，组内按 `updated_at DESC, id ASC` 排序。只有时间严格较晚才优先，同毫秒以 ID 决定顺序。读操作不更新时间。
- `project_artifact_refs` 只承载现有成果的稳定标识与显示名。v0.1 用固定数据验证只读保留，写入表单没有替换引用的字段。详情读取项目和引用时使用同一读快照。
- `project_receipts` 每次成功写入一条，生命周期随项目。保存摘要与原回执，可识别旧请求，避免再次存储完整草稿。容量随成功写入次数增长。

## 字段与派生结果

对文本执行 JavaScript `trim()`，内部空格和换行保持原样。名称与主题空白报错，目标和范围空白转为 `null`。服务端检查全角空格等 Unicode 空白，SQLite 的 `trim` 只作补充约束。

### 金额规则

1. 写入字段 `budgetInput` 类型为字符串。去除首尾空白后为空，保存 `null`。
2. 仅将全角数字 ０ 至 ９ 映射到 ASCII 数字。整数主体的完整格式为 `^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$`。先检查首字符为半角负号且剩余部分符合该格式的输入（如 `-1`、`-１,０００`），直接提示金额范围错误。其余输入用完整字符串匹配该格式，失败时提示整数及分组格式错误。仅在匹配成功后移除半角分组逗号。
3. 忽略前导零后，结果必须有 1 至 9 位且大于零。通过后转为整数，范围为 1 至 999,999,999。禁用浮点取整和前缀解析。全部字段校验通过后才写入。
4. 读取字段 `budgetJpy` 为整数或 `null`。展示可带分组符，编辑时还原为无分组数字或空串。预算只表达项目上限。

`missingFields` 依次收集为空的 `objective`、`scope`、`budgetJpy`。仅当缺项为空且 `archivedAt` 为空时 `readyForPlanning` 为真。两者均从最新持久化字段派生。前端另行检查未提交的编辑和待核对命令。

## 写事务

对于创建、修改、归档，先校验结构和参数。修改和归档的预期版本来自用户编辑或确认时的快照，后台查询结果不能替换该版本。按固定顺序将操作名、目标 ID、预期版本和全部规范化字段组成 JSON 数组，无关位置用 `null`，对 UTF-8 编码计算 SHA-256。幂等键由客户端为一次操作生成，独立于摘要。

在同一个 `BEGIN IMMEDIATE` 事务内执行下列步骤。

1. **先检查回执**。同一键、同一摘要直接返回原项目 ID 和提交版本。摘要不同返回 `KEY_REUSED`。即使项目后来被更新或归档，也先处理原成功回执。
2. **再检查目标**。创建生成 UUID。修改和归档依次检查项目存在、版本匹配、尚未归档。依次对应 `NOT_FOUND`、`VERSION_CONFLICT`、`ARCHIVED`。过期窗口对已归档项目的修改优先报告版本冲突。
3. **写一次变更**。修改或归档都使用 `WHERE id = ? AND version = ? AND archived_at IS NULL`，更新时版本加一。归档同时写入相同的修改和归档时间。只有命中一行才继续，否则回滚并重新确定冲突原因。
4. **保存回执并提交**。插入键、摘要、项目 ID、提交版本。事务确认提交后才响应成功。插入回执失败也要回滚项目写入。数据库繁忙或写入失败时只在确认未提交后报告明确失败。无法确认时用原命令与原键核对。

例如甲从 v1 保存为 v2，乙从 v2 保存为 v3 后，甲的原请求重放仍返回 v2 的回执。随后按 ID 读取的是 v3，列表排序和项目内容均保持 v3。
