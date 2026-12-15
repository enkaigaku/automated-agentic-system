## 变更目的

关联 SPEC、用户故事与验收编号，说明本次范围和保留给后续的工作。

## 验证证据

在仓库根目录执行 `pnpm verify` 并记录各步结果。

- [ ] `pnpm format:check`
- [ ] `pnpm lint`（零警告）
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm build`
- [ ] `pnpm test:e2e`

记录规则豁免理由、未运行的检查、迁移风险、授权或费用影响及回退方式。

## 审查与合并

- [ ] 已核对最新提交的 Claude 审查和 CI 结果
- [ ] 已记录问题的处理依据、回归测试或尚待决策的事项
- [ ] 项目负责人确认合并
