# SPEC-002 · 数据模型与一致性

[技术设计](plan.md) · [HTTP 契约](contracts/planning.openapi.yaml) · [事件契约](agent.md)

## 持久化边界

沿用 projects 的 UUID、规范化文本、version、archived_at 与预算字段。新增表用 Drizzle 迁移，连接启用外键。以下为逻辑字段与约束。时间存 UTC 毫秒，API 使用 UTC ISO 8601。金额与计数检查整数、安全范围和非负。可空与零含义不同。完整 JSON 在写入及读回时都按版本化结构校验。

| 表 | 键、内容与约束 |
| --- | --- |
| planning_heads | project_id 主键并引用 projects，last_version 初始 0，current_version 可空，input_epoch 初始 0。当前非空时须等于 last_version 且指向本项目计划。无行按初始值读取。 |
| plan_versions | 主键 (project_id, version)，revision 从 1 递增。保存 input_epoch、项目版本、研究输入快照、问题和任务、创建来源、原请求或父版本、创建及保存时间、confirmed_at。AI 原请求唯一，历史版本不可更新。 |
| planning_quotes | quote_id 主键，关联项目。保存完整 Quote 快照、授权依据、报价配置摘要、softLimitJpy、风险文案版本、美元换算依据、有效期及状态 open / declined / consumed。快照不变，消费或拒绝后不可再用。 |
| planning_requests | request_id 主键，quote_id 唯一。保存 project_id、授权决定、时间、与报价匹配的 riskVersion 及 acceptOverrun=true、首次停止记录、结果状态、结果版本、原因、最后更新时间、唯一 attempt_id、获准的 instance_id 和派发许可的领取时间。按项目建立活动请求部分唯一索引。 |
| planning_charges | 每个请求一行。预留、已结算、估算、超额、原币账单、用量、结算证据标识和状态。已结算金额可空。异常时保留已有事实，另记冲突证据。 |
| planning_events | 唯一 (provider_id, event_id)，关联 request_id、attempt_id、时间、类别、载荷摘要、处理结论和脱敏原因。上游调用按 (provider_id, call_id) 唯一归属请求，调用和费用证据另以 (provider_id, call_id, kind, record_id) 去重。事件与证据不能跨项目引用。 |
| planning_receipts | 规划写命令独立 UUID 主键，保存项目、操作、规范化命令摘要、成功状态码及回执或原报价引用。保留至项目生命周期结束。同一项目版本允许多次操作，不复用 project_receipts。 |
| planning_checks | 核对请求的持久队列，request_id 唯一，含待处理标志和最后核对结果。重复核对可合并，仅可读原供应方证据。 |

项目内的引用使用 (project_id, id) 复合外键和对应唯一键。规划请求、报价和版本不可跨项目组合。计划源请求与结果版本有循环引用时，先创建请求，生成成功后先插入版本再绑定结果。版本列表保留历史，接口按 version 倒序。请求按授权时间倒序、ID 升序。只读详情来自同一读事务。无研究运行、无成果引用伪造。

### 0001 迁移与离线实现

`0001_research_planning.sql` 增加六张物理表。请求与费用一对一，逻辑上的 planning_charges 随请求存为同一个受校验的 snapshot，planning_checks 的待处理位为同一行的 check_pending。单次事务一起更新，避免读到半笔结算。结构化事件保留在请求快照，planning_events 保留事件 ID、请求 ID、类别、时间和摘要，比较首次结果时不依赖后来可能被用户修改的版本正文。时间列存 UTC 毫秒，快照使用契约规定的 UTC 字符串。单一离线替身使用全局 UUID 标识事件。

### 0002 迁移与证据核对

- `planning_bindings` 在报价时绑定 providerId，派发事务内写入唯一 instanceId 和领取时刻。重启仅扫描当前通道的请求。旧库无绑定时拒绝派发，不替未核清请求猜测通道。
- `planning_calls` 用供应方与调用 ID 联合主键限制调用只能归属一个请求。一次终局证据必须覆盖全部调用，每次调用每种证据只含一条终局记录。用量按互斥类别汇总，原币按十进制汇总，逐项检查与请求级总数一致才允许结算。不同种类采用同一调用集合。
- `planning_events` 的事件键编码供应方与事件 ID，时间为事件发生时刻。接纳时间另存于请求时间线。仅费用事件在 `planning_evidence` 留下脱敏后可重验的快照。状态为 accepted、conflict 或 correction。计算事件摘要前对调用按 callId、对总用量及每笔调用的用量按 category 以 UTF-16 码元顺序排序，不依赖运行环境的区域设置。问题和任务顺序保持不变。摘要相同的重送不改账，不能以新的传输 ID 重新启用已被更正的旧凭据。
- 自动更正限于一次可定位的计量冲突。必须由原实例的只读核对返回，明确引用当前有效事件及冲突事件，调用集合相同，记录 ID 全新。保留此前凭据，在同一事务替换结算额。订阅模式的原币补账不改变用量折算。涉及多项冲突、结果冲突或归属不明时维持阻断。
- `check_pending` 用于显式核对。核对过程发生异常时保留标志。启动扫描还包括已领取但结果或费用未明的请求。生产 Provider 当前无可用通道，上述行为由隔离替身验证。

## 保存与项目联动

**写入顺序**　校验来源和结构 → BEGIN IMMEDIATE → 查原键 → 读取真实状态 → 业务校验 → 条件写入、事件与回执 → 提交。摘要取操作、项目、目标和确定顺序的规范化正文。相同摘要返回原响应，即使状态已变化。异命令 409 KEY_REUSED。写入明确回滚允许原命令重试，提交结果未明返回 RESULT_UNKNOWN。状态冲突必须重新读取，不能擅自将旧输入绑定新版本。

- Basis 为 projectVersion 加当前计划的 version、revision、confirmed，当前计划为空时 plan 为 null。所有非空版本的操作均比较完整 Basis。确认 CAS 只允许当前、未确认、资料适用的修订。首次确认写时间且 revision 加一，重放原键返回原回执，使用最新已确认快照再次确认返回现有记录。旧快照新键报 STALE_BASIS。
- 问题和任务按顺序排列。保存前去除各文本首尾空白，保留内部换行，按稳定 ID、顺序和文本比较。无变化返回原修订。未确认时原行 revision 加一。已确认时新增 last_version + 1，revision 为 1，confirmed_at 为空。重新生成成功也新增一版，来源标为 AI。只在提交成功时推进 head。所有更新检查受影响行数。
- 扩展 writeProject 的现有事务。比较规范化后的 topic、objective、scope，任一变化时 input_epoch 加一并清空 current_version，last_version 不回退。旧计划状态 outdated，即使改回原文仍须重新规划。单改名称或预算只改变项目版本，已确认计划保留。归档后状态优先显示 archived。其他版本若非当前显示 historical，保留原确认时间。
- 项目写入、计划保存或确认导致 Basis 改变时，已预留未派发的旧请求同步失效并释放额度。派发后不擅自释放，结果提交时重比 Basis，冲突记 stale，核费继续。归档后核对允许更新账务与审计，禁止写新计划。计划操作不更新 projects.version 或列表排序。后续 SPEC-003 须重新检查项目未归档、当前已确认、资料适用、执行授权和可用预算。

## 授权、派发和恢复

| 当前状态 | 触发与条件 | 事务内效果 |
| --- | --- | --- |
| open 报价 | decline 或明确拒绝 | 记 declined，零调用。仅关闭窗口未能送达时等待自然到期，绝不自动接受。 |
| open 报价 | authorize，明确接受当前版本的超支提示，严格早于失效时刻，配置与 Basis 一致，余额足够且无阻断 | 消费报价，创建带唯一 attempt_id 的 reserved 请求和 held 预留，提交后才通知调度者。 |
| reserved | 撤销、配置或资料失效、不能派发 | cancelled，记 revoked 或 invalidated，释放预留。撤销与领取只允许一个条件更新成功。 |
| reserved | 最后复查通过 | 按原 attempt_id 写 dispatching、获准的 instance_id 和领取时间，提交后允许该尝试向受控通道发出。此后拒绝撤销。 |
| dispatching | 超时、崩溃、未知响应 | 记 unknown，按原标识核对，禁止再次生成。 |
| dispatching / unknown | 获得终局记录 | 验证后原子写 succeeded 和计划引用、stale 或 failed。费用单独推进。已证实未发出时记 failed 并释放。 |

派发领取是应用放行外部请求的不可撤回点。若领取后未转发，须由受控通道证明未发出，不能凭本地进程退出释放预留。无效或到期许可不能转发。

**停止与结算分离**　一次领取许可只允许一条 SDK 查询。观察到阈值或中止信号后先阻止继续派发并写入首次停止记录。记录中的 reason、at、estimateJpy 分别表示原因、触发时刻和当时可用的估算。落库失败也要中止，重启后走原请求核对。结果未明记 unknown，确认停止且未提交成果时记 stopped。stopped 为结果终态，仍需独立核清费用。停止记录提交后拒绝迟到计划，已提交版本不回滚。停止状态不释放未核清的预留。终局确认实际超额时，即使查询已结束也要显示超额，不伪造早先的停止事件。

部分唯一索引覆盖 reserved、dispatching、unknown。即使已有结算也不得越过结果未知的请求。启动时重扫 reserved 并重验，已领取的请求只允许查询，查不到记录不推断未调用。核对结果不可恢复须有供应方终局证据。完成后的重复结果只读原记录。迟到的旧尝试不能覆盖新进度，但可信的实际费用必须独立核对。计费渠道不支持只读核对时不得上线。

## 金额和核对

1. 每类互斥用量以整数计，单价、汇率为十进制字符串。转换成整数分子与十的幂分母，使用 BigInt 有理数运算。按类别累加 units × unitPrice / unitSize，报价按每类 quotedUnits 计算，涵盖适用的缓存、地域和附加费用，报价数据缺失时拒绝报价。结算时替换为已核实用量或最终应计账单，禁止按报价封顶。最后乘 fxJpyPerUnit 后按 (分子 + 分母 − 1) 整除分母。JPY 账目折算汇率为 1。另存 jpyPerUsd 的有效来源及时间供 SDK 阈值换算，美元报价沿用原汇率。报价向上取整后必须为正，零费用结算仍为 0。严禁中途四舍五入和二进制浮点。超出安全整数范围的金额不可报价，异常原始金额保留为十进制证据。
2. 预算快照由项目内所有记录求和。availableJpy = max(0, limit − settled − held)，shortfallJpy = max(0, settled + held − limit)。预算为空时 availableJpy 为空，差额显示为 0 并标记缺项。预览时可展示不足，确认时重算。领取时保留自身占用，比较总额，不重复扣本次预留。余额恰好足够可发出。
3. held 或 pending 保留全额，pending 表示终局费用待核对。确认未发生或零成本时 released，已核实正金额时 settled。两者均清空 heldJpy，明确零记 0。订阅按完整最终用量与锁定费率结算，单列实付。[002A 数据增量](002a-api-key/contracts.md)通过 0003 迁移扩展 planning_bindings 并新增 planning_transfers，支持独立的 API 用量成本模式，核清全部转发后按锁定单价抵扣，账单单列。账单模式仅凭最终原币账单换算。结果与结算可任意先后。账单补发不得重复抵扣，重复证据无副作用。
4. 报价 softLimitJpy 同时为预留金额。最终 overrunJpy = max(0, settledJpy − softLimitJpy)，未核清为 null。它与项目级 shortfallJpy 分开计算。超额本身不属于异常，按核实金额入账一次，不能自动追加或补跑。结果终结、费用已核清、余额足够时，只接受新的报价和授权。
5. 相同标识不同事实、结果或金额矛盾时记 anomaly，阻止该项目新增受限调用。冲突不覆盖原值，未决预留保留。仅匹配原请求、明确替代关系的权威更正证据可解除异常，原证据留存。提高预算或超时不会解除限制。

## 迁移与回退

只新增表、索引和外键。迁移前退出所有写进程，复制一致数据库备份并记录校验值。用 SPEC-001 固定库验证预算为空、已归档、旧回执及引用读回。首次读取不批量改写项目。迁移失败停止应用并保留原库。回退前关闭授权和派发，保留含费用及待核对请求的完整新库，禁止将旧库当成没有支出的新起点。旧程序只可在隔离副本验证。
