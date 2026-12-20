# 首次贡献练习 · 为日元预算补一条测试

目标是完整走一次需求定位、验证、审阅和交接。这个练习只改一个测试文件，无需创建 PR。请先完成[本地练习](getting-started.md)，按[贡献指南](../../CONTRIBUTING.md)在独立分支或临时副本练习。

## 从规格推导期望

读 [SPEC-001 AC-06](../../specs/001-project-management/spec.md#ac-06-预算样例)。`０００,００５` 使用全角数字，英文逗号右侧有三位，去掉前导零后是 5。与它对照的 `50,00` 分组错误，不能直接删掉逗号后按 5000 处理。追到 [T006](../../specs/001-project-management/tasks.md) 和[解析器](../../packages/projects/src/budget.ts)。

## 验证测试确实有效

1. 在仓库根目录运行 `pnpm exec vitest run packages/projects/src/budget.test.ts`，记下通过数。
2. 在[预算测试](../../packages/projects/src/budget.test.ts)第一个 `test.each` 中，紧接 `['00,500', 500],` 加入下列一行。练习时先故意把期望写成 50，重跑同一命令，确认只多出一条失败且实际结果是 5。这一步仅验证测试能捕获差异。
3. 把期望恢复成如下正确值，重跑，确认原有格式错误对照仍通过，总通过数增加一条。

```ts
  ['０００,００５', 5],
```

4. 运行 `git diff -- packages/projects/src/budget.test.ts` 检查只有这一条新增断言，再按[测试指南](../development/testing.md)运行 `pnpm verify`。

## 交接

按 [PR 模板](../../.github/pull_request_template.md)写一段模拟记录，注明 SPEC-001 AC-06、基准提交、测试前后数量、故意错误时的观察、完整验收和未覆盖范围。产品行为与费用权限应保持不变。练习后可在编辑器中只撤销自己添加的那一行，再检查差异。若已有同一用例，按规格选择另一个尚未覆盖的等价输入。
