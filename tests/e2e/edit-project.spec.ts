import { decodeError } from '../../packages/projects/src'
import { test, expect, btn, fill, edit, draft, complete, inject, restore } from './fixtures'

for (const tie of [false, true])
  test('AC-04 保存五项、查看与重启 ' + (tie ? '同毫秒' : '严格倒序'), async ({ page: p, app }) => {
    const [a, b] = [await app.seed(), await app.seed()].sort()
    await edit(p, b)
    for (const [key, value] of Object.entries(complete)) await p.locator('#' + key).fill(value)
    await btn(p, '保存修改').click()
    await expect(p.getByText('规划资料已齐备')).toBeVisible()
    if (tie)
      app.db
        .prepare(
          'UPDATE projects SET updated_at=(SELECT updated_at FROM projects WHERE id=?) WHERE id=?',
        )
        .run(b, a)
    const order = (tie ? [a, b] : [b, a]).map((id) => '/projects/' + id)
    for (const restart of [false, true]) {
      if (restart) await app.restart()
      await p.goto('/projects')
      await expect(p.locator('.row')).toHaveCount(2)
      expect(
        await p.locator('.row').evaluateAll((rows) => rows.map((r) => r.getAttribute('href'))),
      ).toEqual(order)
      await p.locator('.row[href="/projects/' + a + '"]').click()
      await expect(p.locator('h1')).toHaveText(draft.name)
    }
    await p.goto('/projects/' + b)
    await expect(p.locator('dd')).toHaveText([
      draft.topic,
      complete.objective,
      complete.scope,
      '100 日元',
    ])
    await expect(p.locator('h1')).toHaveText(complete.name)
    expect(app.counts()).toEqual({ projects: 2, receipts: 3 })
  })
test('AC-05 清空预算、拒绝空主题', async ({ page: p, app }) => {
  const id = await app.seed(complete)
  await edit(p, id)
  await p.locator('#budgetInput').clear()
  await btn(p, '保存修改').click()
  await expect(p.locator('.readiness')).toHaveText('规划前待补充：项目预算')
  await btn(p, '编辑项目').click()
  await p.locator('#topic').clear()
  await btn(p, '保存修改').click()
  await expect(p.locator('.error')).toHaveText('请填写研究主题')
  await p.reload()
  await expect(p.locator('dd')).toHaveText([
    draft.topic,
    complete.objective,
    complete.scope,
    '未设置',
  ])
  expect(app.counts()).toEqual({ projects: 1, receipts: 2 })
})

test('AC-06 页面与接口的预算样例', async ({ page: p, app, baseURL }) => {
  const id = await app.seed(complete)
  await p.goto('/projects/' + id)
  for (const [raw, value] of [
    ['1', '1'],
    ['５０００', '5,000'],
    ['5,000', '5,000'],
    ['999999999', '999,999,999'],
    ['　', ''],
  ]) {
    await btn(p, '编辑项目').click()
    await p.locator('#budgetInput').fill(raw)
    await btn(p, '保存修改').click()
    await expect(p.locator('dd').last()).toHaveText(value ? value + ' 日元' : '未设置')
  }
  await btn(p, '编辑项目').click()
  for (const raw of ['0', '-1', '1000000000', '1.5', '1.00', '1e3', '¥500', '50,00']) {
    const error = ['0', '-1', '1000000000'].includes(raw) ? /金额应在/ : /整数.*分组/
    await p.locator('#budgetInput').fill(raw)
    await btn(p, '保存修改').click()
    await expect(p.locator('.error')).toHaveText(error)
    await expect(p.locator('#budgetInput')).toHaveValue(raw)
    const response = await p.request.put('/api/projects/' + id, {
      headers: { Origin: baseURL!, 'Idempotency-Key': crypto.randomUUID() },
      data: { expectedVersion: 6, fields: { ...complete, budgetInput: raw } },
    })
    expect(response.status()).toBe(422)
    expect(
      decodeError('update', response.status(), await response.json())?.fields?.budgetInput,
    ).toMatch(error)
  }
  expect(await (await p.request.get('/api/projects/' + id)).json()).toMatchObject({
    version: 6,
    budgetJpy: null,
  })
})

test('AC-08 回执写入失败后保留草稿并重试', async ({ page: p, app }) => {
  await fill(p)
  for (const creating of [true, false]) {
    if (!creating) {
      await btn(p, '编辑项目').click()
      await p.locator('#name').fill('新名称')
      await p.locator('#budgetInput').fill('99')
    }
    const save = btn(p, creating ? '创建项目' : '保存修改')
    app.db.exec(inject)
    await save.click()
    await expect(p.getByRole('alert')).toContainText('保存失败')
    await expect(p.locator('#name')).toHaveValue(creating ? draft.name : '新名称')
    await expect(p.locator('#budgetInput')).toHaveValue(creating ? '' : '99')
    const count = creating ? 0 : 1
    expect(app.counts()).toEqual({ projects: count, receipts: count })
    if (!creating)
      expect(app.db.prepare('SELECT name,budget_jpy FROM projects').get()).toEqual({
        name: draft.name,
        budget_jpy: null,
      })
    app.db.exec(restore)
    await save.click()
    await expect(p.locator('h1')).toHaveText(creating ? draft.name : '新名称')
  }
  await expect(p.locator('dd').last()).toHaveText('99 日元')
  expect(app.counts()).toEqual({ projects: 1, receipts: 2 })
})
