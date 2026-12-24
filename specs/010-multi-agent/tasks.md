# 任务与一致性分析

- [x] T001 · FR-01 / AC-01 · 角色与权限。并行选项、调研执行与角色跟踪
- [x] T002 · FR-02 / AC-02 · 并发共享预算。固定费率竞争和在途结果。依赖 T001
- [x] T003 · FR-03 / AC-03 · 故障隔离与恢复。失败重试、会话丢失、串并行结果对照。依赖 T002

逐项对照[需求](spec.md)和[方案](plan.md)。验证数据归属、停止与失败路径，确认测试不依赖私人凭据。P-03 至 P-06 的授权、可观测性、恢复和预算约束继续适用。

## 验证与评测

[固定回归](../../tests/planning/team.test.ts) · [浏览器演练](../../tests/e2e/research.spec.ts)。以本次 PR 的提交和 CI 记录为准。

在仓库根目录执行以下命令，使用 [A–D 固定资料](../../tests/planning/sources.ts)与临时数据库。

```sh
pnpm exec vitest run tests/planning/team.test.ts tests/planning/report.test.ts --reporter=verbose
```

| 验收 | 测试与直接断言 |
| --- | --- |
| AC-01 | [报告回归](../../tests/planning/report.test.ts) 的「006/010 AC-01 至 03」按资料完整与否、是否并行交叉执行四种组合。完整时事实列表逐项等于 A、B、C，变化增加 2 个百分点并引用 A、C。仅 A、B 时分析为空。每节问题按计划逐一比较，重新打开后报告一致。 |
| AC-02 | [并发回归](../../tests/planning/team.test.ts) 的「同时派发」用固定单价 3 日元及上限 3、6，分别断言一项和两项许可、对应余额和写入数量。双路在途归档时断言状态 blocked、调用两次、records 为空。取消时断言状态 cancelled、仅两次 permit 事件、records 为空。这里没有对日志做断言。合成单价 3 日元，授权上限 5、7 的实际消耗分别为 3、6 日元。 |
| AC-03 | 同文件「部分失败」核对尝试数为 1 和 2。「双路暂停」恢复后只保存 A–D 四条。注入 SQLite 单路写入失败时，另一路记录标识保持不变。第十轮后再重试、修改计划后重试，均应报错且整个快照不变。 |

这些验收使用同进程执行单元和本地报告规则，没有调用额外模型。每次授权重试只派发一轮失败项。轮次从 0 开始，恢复与重试均递增轮次，轮次达到 10 后不再接受重试。

### 复验记录

- 2026-12-24 UTC，提交 [369bd5f](https://github.com/enkaigaku/automated-agentic-system/commit/369bd5fdc84030e1caba06075cceda3f3d04cbd4) 在隔离工作区运行 pnpm verify。docs:check、格式、ESLint、严格类型检查、生产构建均通过。Vitest 40 个文件 255 项、Node 28 项、Chromium 52 项通过。远端 [CI #47](https://github.com/enkaigaku/automated-agentic-system/actions/runs/51682398492) 的 verify、Linux 容器双架构、Windows 和 macOS 检查均通过。
- 上述完整套件包含 [执行和取消](../../tests/planning/research.test.ts)、[迟到与损坏处理](../../tests/planning/dispatch.test.ts)、[证据](../../tests/planning/evidence-library.test.ts)、[核查](../../tests/planning/checker.test.ts)、[报告](../../tests/planning/report.test.ts)、[恢复](../../tests/planning/resume-run.test.ts)、[审批](../../tests/planning/approvals.test.ts)、[来源](../../tests/planning/external.test.ts)、[双路](../../tests/planning/team.test.ts)及浏览器演练。联网评测与离线套件分开，见 [外部来源评测](../009-external-sources/tasks.md)。
- 在该提交上追加并行取消、上限 5 和 7、计划变更后重试四个用例。上方专项命令已在 2026-12-24 UTC 执行，两个文件 17 项通过。追加后的全量结果以 [PR #15 检查](https://github.com/enkaigaku/automated-agentic-system/pull/15/checks) 及 PR 修订记录为准。
