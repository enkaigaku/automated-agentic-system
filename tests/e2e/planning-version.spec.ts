import type { Page } from '@playwright/test'
import { writeProject } from '../../packages/database/src'
import { btn, complete, expect } from './fixtures'
import { test, approve } from './planning-fixtures'
import { bill, billing, inputPlan, measured } from '../planning/provider'
import { plannerCases } from '../planning/fixtures'

const question = (page: Page) => page.getByLabel('研究问题 1', { exact: true })
async function edit(page: Page, value: string) {
  await btn(page, '编辑计划').click()
  await question(page).fill(value)
  await btn(page, '保存草稿').click()
  await expect(page.getByText(value, { exact: true })).toBeVisible()
}
async function confirm(page: Page) {
  await btn(page, '确认计划').click()
  await btn(page, '确认此版本').click()
  await expect(page.locator('.plan-badge')).toHaveText('已确认')
}

test('AC-05/07 东京计划新增问题，定位缺少任务，删除后重开只保留 v1', async ({
  app,
  page,
  planning: p,
}) => {
  const { topic, objective, scope } = plannerCases.E1
  const id = await app.seed({ ...complete, topic, objective, scope })
  await p.service.run(id, p.reserve(id))
  await app.restart()
  await p.open(page, id)
  await expect(page.getByText(/比较年份、年龄和人口分母/)).toBeVisible()
  await expect(page.getByText('核对付费意愿调查')).toBeVisible()
  await expect(page.locator('.plan-badge')).toHaveText('草稿')
  await btn(page, '编辑计划').click()
  await btn(page, '添加问题').click()
  const added = page.getByLabel('研究问题 3', { exact: true })
  await added.fill('新增问题')
  await btn(page, '删除任务').last().click()
  await btn(page, '保存草稿').click()
  await expect(btn(page, '添加任务').last()).toBeFocused()
  await expect(added).toHaveValue('新增问题')
  await btn(page, '添加任务').last().click()
  for (const [label, value] of [
    ['要做什么', '检查样本'],
    ['研究方法', '比较构成'],
    ['所需资料', '样本表'],
  ])
    await page.getByLabel(label, { exact: true }).last().fill(value)
  await btn(page, '删除问题').last().click()
  await btn(page, '取消').click()
  await btn(page, '删除问题').first().click()
  await btn(page, '删除问题及任务').click()
  await btn(page, '保存草稿').click()
  await expect(page.getByText('检查样本')).toBeVisible()
  await page.reload()
  await expect(page.getByText('比较构成')).toBeVisible()
  await expect(page.getByText('查找两年的人口原表')).toHaveCount(0)
  expect(p.view(id).versions).toHaveLength(1)
  expect(p.view(id).basis.plan).toEqual({ version: 1, revision: 2, confirmed: false })
  expect(p.provider.calls).toBe(1)
  expect(p.view(id).budget.settledJpy).toBe(18)
})

test('AC-08/13 确认取消、写回执前回滚、提交后丢回执与原键恢复', async ({
  app,
  page,
  planning: p,
}) => {
  const id = await app.seed(complete)
  await p.service.run(id, p.reserve(id))
  await page.goto('/projects/' + id + '/planning')
  await btn(page, '确认计划').click()
  await btn(page, '取消').click()
  expect(p.view(id).basis.plan?.confirmed).toBe(false)
  await confirm(page)
  const v1 = p.view(id).versions[0]
  await btn(page, '编辑计划').click()
  await question(page).fill('本地修改')
  await page.getByRole('link', { name: complete.name }).click()
  await btn(page, '继续编辑').click()
  app.db.exec(
    "CREATE TRIGGER lose BEFORE INSERT ON planning_receipts BEGIN SELECT RAISE(ABORT,'rollback'); END",
  )
  await btn(page, '保存草稿').click()
  await expect(page.getByRole('alert')).toContainText('写入失败')
  await expect(question(page)).toHaveValue('本地修改')
  expect(p.view(id).versions).toEqual([v1])
  app.db.exec('DROP TRIGGER lose')
  const keys: string[] = []
  await page.route('**/planning/versions/save', async (route) => {
    keys.push(route.request().headers()['idempotency-key'])
    if (keys.length !== 1) return route.fallback()
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    return route.abort()
  })
  await btn(page, '保存草稿').click()
  await expect(btn(page, '核对提交结果')).toBeVisible()
  await page.reload()
  await expect(question(page)).toHaveValue('本地修改')
  await expect(question(page)).toBeDisabled()
  await btn(page, '核对提交结果').click()
  await expect(question(page)).toHaveCount(0)
  const savedQuestion = page.getByRole('heading', { name: '本地修改', exact: true })
  await expect(savedQuestion).toBeVisible()
  expect(keys).toEqual([keys[0], keys[0]])
  await btn(page, '编辑计划').click()
  await btn(page, '保存草稿').click()
  await expect(savedQuestion).toBeVisible()
  await app.restart()
  await page.reload()
  await expect(savedQuestion).toBeVisible()
  expect(p.view(id).versions).toHaveLength(2)
  expect(p.view(id).versions[1]).toEqual({ ...v1, status: 'historical' })
  expect(p.view(id).basis.plan).toEqual({ version: 2, revision: 1, confirmed: false })
  expect(p.provider.calls).toBe(1)
})

test('AC-09/20 v1 与 v2 最后保存值、取消和失败不升版，重启可回看三版', async ({
  app,
  page,
  planning: p,
}) => {
  test.setTimeout(45000)
  const id = await app.seed(complete)
  await p.service.run(id, p.reserve(id))
  await p.open(page, id)
  await edit(page, 'v1 初稿')
  await edit(page, 'v1 定稿')
  await confirm(page)
  const original = p.view(id).versions[0]
  await btn(page, '重新生成').click()
  await btn(page, '拒绝报价').click()
  await expect(page.getByText(/已拒绝报价/)).toBeVisible()
  expect(p.view(id).versions).toEqual([original])
  await btn(page, '编辑计划').click()
  await btn(page, '取消编辑').click()
  await edit(page, 'v2 初稿')
  await edit(page, 'v2 定稿')
  expect(p.provider.calls).toBe(1)
  p.provider.events = [{ kind: 'failed', reason: 'NOT_SENT' }]
  await p.service.run(id, p.reserve(id))
  await app.restart()
  await page.reload()
  await expect(page.getByText('v2 定稿')).toBeVisible()
  await expect(page.locator('.ledger-entry').first()).toContainText('确认未发出')
  await btn(page, '重新生成').click()
  await approve(page)
  p.provider.events = [{ kind: 'result', content: inputPlan }, measured]
  await p.service.run(id, p.view(id).requests[0].requestId)
  await app.restart()
  await page.reload()
  await expect(page.getByText('人口占比如何变化？')).toBeVisible()
  for (const version of [1, 2]) {
    await page.getByRole('button', { name: new RegExp('v' + version + ' · 历史') }).click()
    await expect(page.getByText('v' + version + ' 定稿')).toBeVisible()
    await expect(btn(page, '编辑计划')).toHaveCount(0)
  }
  const data = p.view(id)
  expect(data.versions).toHaveLength(3)
  expect(data.versions[2]).toEqual({ ...original, status: 'historical' })
  expect(data.versions[1]).toMatchObject({ version: 2, revision: 2, confirmedAt: null })
  expect(data.basis.plan).toEqual({ version: 3, revision: 1, confirmed: false })
  expect(data.budget.settledJpy).toBe(36)
})

test('AC-10 已确认 v1 双标签编辑，迟到结果与重复费用不能覆盖 v2', async ({
  app,
  page,
  planning: p,
}) => {
  const id = await app.seed(complete)
  await p.service.run(id, p.reserve(id))
  await p.open(page, id)
  await confirm(page)
  const v1 = p.view(id).versions[0]
  const rid = p.reserve(id)
  p.provider.events = [{ kind: 'unknown' }]
  await p.service.run(id, rid)
  await btn(page, '编辑计划').click()
  await question(page).fill('本地输入')
  const other = await page.context().newPage()
  await p.open(other, id)
  await edit(other, '乙保存的修改')
  await btn(page, '刷新规划').click()
  await expect(btn(page, '保存草稿')).toBeDisabled()
  await expect(question(page)).toHaveValue('本地输入')
  p.provider.events = [{ kind: 'result', content: inputPlan }, measured, measured]
  await p.service.inspect(id, rid)
  await other.reload()
  await expect(other.getByText('乙保存的修改')).toBeVisible()
  await expect(other.locator('.ledger-entry').first()).toContainText('结果已过期')
  expect(p.view(id).versions).toHaveLength(2)
  expect(p.view(id).versions[1].confirmedAt).toBe(v1.confirmedAt)
  expect(p.view(id).budget.settledJpy).toBe(36)
  expect(p.provider.calls).toBe(2)
})

test('AC-14/15 变更预算保留计划，归档后迟到结果只核费，原地址只读', async ({
  app,
  page,
  planning: p,
}) => {
  const id = await app.seed(complete)
  await p.service.run(id, p.reserve(id))
  await p.open(page, id)
  await confirm(page)
  const original = p.view(id).versions[0]
  function change(budgetInput: string) {
    writeProject(p.db, {
      action: 'update',
      key: crypto.randomUUID(),
      target: id,
      body: {
        expectedVersion: p.view(id).basis.projectVersion,
        fields: { ...complete, name: '新项目名', budgetInput },
      },
    })
  }
  change('')
  await page.reload()
  await expect(page.getByText(/请补齐项目预算/)).toBeVisible()
  change('17')
  await page.reload()
  await expect(page.locator('aside')).toContainText('项目缺口1 日元')
  change('100')
  expect(p.view(id).versions).toEqual([original])
  const rid = p.reserve(id)
  p.provider.events = [{ kind: 'unknown' }]
  await p.service.run(id, rid)
  writeProject(p.db, {
    action: 'archive',
    target: id,
    key: crypto.randomUUID(),
    body: { expectedVersion: p.view(id).basis.projectVersion },
  })
  p.provider.events = [{ kind: 'result', content: inputPlan }, measured]
  await p.service.inspect(id, rid)
  await app.restart()
  await page.reload()
  await expect(page.getByText(/项目已归档/)).toBeVisible()
  for (const name of ['确认计划', '编辑计划', '重新生成', '获取报价'])
    await expect(btn(page, name)).toHaveCount(0)
  expect(p.view(id).versions).toEqual([{ ...original, status: 'archived' }])
  expect(p.view(id).budget.settledJpy).toBe(36)
  expect(p.provider.calls).toBe(2)
})

test('AC-21/22 同版修改使旧确认失效，范围变更后重新报价才有 v2', async ({
  app,
  page,
  planning: p,
}) => {
  const id = await app.seed(complete)
  await p.service.run(id, p.reserve(id))
  await p.open(page, id)
  await btn(page, '确认计划').click()
  const other = await page.context().newPage()
  await p.open(other, id)
  await edit(other, '修订问题')
  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(btn(page, '确认此版本')).toBeDisabled()
  await btn(page, '取消').click()
  expect(p.view(id).basis.plan?.confirmed).toBe(false)
  writeProject(p.db, {
    action: 'update',
    target: id,
    key: crypto.randomUUID(),
    body: { expectedVersion: 1, fields: { ...complete, scope: '新范围' } },
  })
  await page.reload()
  await btn(page, '获取报价').click()
  await btn(page, '拒绝报价').click()
  await expect(page.getByText(/已拒绝报价/)).toBeVisible()
  expect(p.provider.calls).toBe(1)
  await btn(page, '获取报价').click()
  await approve(page)
  await p.service.run(id, p.view(id).requests[0].requestId)
  await page.reload()
  await expect(page.getByText('新范围', { exact: true })).toBeVisible()
  expect(p.view(id).basis.plan).toEqual({ version: 2, revision: 1, confirmed: false })
  expect(p.view(id).versions[1]).toMatchObject({
    status: 'outdated',
    input: { scope: complete.scope },
  })
  expect(p.provider.calls).toBe(2)
})

test('AC-06/09/12 已确认版本经拒绝和收费失败保持不变，成功后自动转历史', async ({
  app,
  page,
  planning: p,
}) => {
  const id = await app.seed(complete)
  await p.service.run(id, p.reserve(id))
  await p.open(page, id)
  await confirm(page)
  const saved = p.view(id).versions[0]
  const regenerate = btn(page, '重新生成')
  await regenerate.click()
  await btn(page, '拒绝报价').click()
  await expect(page.getByText(/已拒绝报价/)).toBeVisible()
  expect(p.provider.calls).toBe(1)
  expect(p.view(id).versions).toEqual([saved])
  p.provider.config = billing('JPY', '30')
  p.provider.events = [{ kind: 'failed', reason: 'INVALID_OUTPUT' }, bill('8'), bill('8')]
  await p.service.run(id, p.reserve(id))
  await page.reload()
  const latest = page.locator('.ledger-entry').first()
  await expect(latest).toContainText('计划结构不符合要求')
  await expect(latest).toContainText('已结算8 日元')
  expect(p.view(id).versions).toEqual([saved])
  await regenerate.click()
  await approve(page)
  p.provider.events = [{ kind: 'result', content: inputPlan }, bill('10')]
  await p.service.run(id, p.view(id).requests[0].requestId)
  await btn(page, '刷新规划').click()
  await expect(page.getByRole('button', { name: /v2 · 草稿/ })).toBeVisible()
  expect(p.view(id).versions[1]).toEqual({ ...saved, status: 'historical' })
  expect(p.view(id).budget.settledJpy).toBe(36)
  expect(p.provider.calls).toBe(3)
})
