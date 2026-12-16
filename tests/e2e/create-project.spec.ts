import { test, expect, btn, fill, draft } from './fixtures'
import type { Route } from '@playwright/test'

const readFailure = (r: Route) =>
  r.fulfill({ status: 503, json: { code: 'READ_FAILED', message: '读取失败' } })

test('AC-01 取消、最小草稿和跨目录重启', async ({ page: p, app }) => {
  await p.goto('/')
  const add = p.getByRole('link', { name: '新建项目' })
  await add.click()
  await btn(p, '取消').click()
  await expect(p.getByText('创建你的第一个研究项目')).toBeVisible()
  expect(app.counts()).toEqual({ projects: 0, receipts: 0 })
  await fill(p)
  await expect(p.locator('#budgetInput')).toHaveValue('')
  await btn(p, '创建项目').click()
  await expect(p.getByText('已保存')).toBeVisible()
  const url = p.url()
  await app.restart()
  await p.goto('/projects')
  await expect(p.locator('.row')).toHaveCount(1)
  await p.locator('.row').click()
  await expect(p).toHaveURL(url)
  await expect(p.getByText('规划前待补充：研究目标、研究范围、项目预算')).toBeVisible()
  await expect(p.getByText('未设置')).toHaveCount(3)
})

test('AC-02 空白必填项一起提示', async ({ page: p, app }) => {
  await p.goto('/projects/new')
  for (const [name, topic] of [
    ['题目', ''],
    ['', '主题'],
    ['　', '　'],
  ]) {
    await p.locator('#name').fill(name)
    await p.locator('#topic').fill(topic)
    await btn(p, '创建项目').click()
    await expect(p.locator('.error')).toHaveCount(name.trim() || topic.trim() ? 1 : 2)
    await expect(p.locator(name.trim() ? '#topic' : '#name')).toBeFocused()
  }
  expect(app.counts()).toEqual({ projects: 0, receipts: 0 })
})

for (const [status, code] of [
  [0, '丢回执'],
  [409, 'WRITE_FAILED'],
  [422, 'BAD_REQUEST'],
  [503, 'READ_FAILED'],
] as const) {
  test('AC-03 原键核对 ' + status + ' ' + code, async ({ page: p, app }) => {
    await fill(p)
    const writes: unknown[] = []
    p.on('request', (r) => {
      if (r.method() === 'POST') writes.push([r.headers()['idempotency-key'], r.postData()])
    })
    await p.route(
      '**/api/projects',
      async (route) => {
        expect((await route.fetch()).status()).toBe(200)
        if (!status) await route.abort()
        else await route.fulfill({ status, json: { code, message: '异常' } })
      },
      { times: 1 },
    )
    await btn(p, '创建项目').dblclick()
    await expect(btn(p, '重试核对')).toBeVisible()
    expect(writes).toHaveLength(1)
    if (!status) await p.reload()
    await btn(p, '重试核对').click()
    await expect(p.locator('h1')).toHaveText(draft.name)
    expect(writes).toHaveLength(2)
    expect(writes[0]).toEqual(writes[1])
    expect(app.counts()).toEqual({ projects: 1, receipts: 1 })
    if (!status) {
      const first = p.url()
      await fill(p)
      await btn(p, '创建项目').click()
      await expect(p.locator('h1')).toHaveText(draft.name)
      expect(p.url()).not.toBe(first)
      expect(writes[2]).not.toEqual(writes[1])
      expect(app.counts()).toEqual({ projects: 2, receipts: 2 })
    }
  })
}
test('AC-03 回执成功后只重试详情', async ({ page: p, app }) => {
  await fill(p)
  let posts = 0
  p.on('request', (r) => {
    if (r.method() === 'POST') posts++
  })
  await p.route('**/api/projects/*', readFailure, { times: 1 })
  await btn(p, '创建项目').click()
  await expect(p.getByText(/项目已保存/)).toBeVisible()
  await btn(p, '重试读取').click()
  await expect(p.locator('h1')).toHaveText(draft.name)
  expect(await p.evaluate(() => sessionStorage.getItem('research:pending:new'))).toBeNull()
  expect(posts).toBe(1)
  expect(app.counts()).toEqual({ projects: 1, receipts: 1 })
})

test('AC-09 读取重试和未找到', async ({ page: p, app }) => {
  await app.seed()
  await p.route('**/api/projects?*', readFailure, { times: 1 })
  await p.goto('/projects')
  await btn(p, '重试读取').click()
  await expect(p.locator('.row h2')).toHaveText(draft.name)
  await p.goto('/projects/' + crypto.randomUUID())
  await expect(p.getByText('找不到这个项目')).toBeVisible()
  await p.locator('.back').click()
  await expect(p.locator('.row')).toHaveCount(1)
})
