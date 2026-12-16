import { test, expect, btn, edit, complete, replay } from './fixtures'

test('AC-10 旧表单保留本地值，核对后基于新版编辑', async ({ page: a, context, app }) => {
  const b = await context.newPage()
  const id = await app.seed(complete)
  await edit(b, id)
  await b.locator('#name').fill('乙')
  await edit(a, id)
  await a.locator('#budgetInput').fill('５０００')
  const original = a.waitForRequest((r) => r.method() === 'PUT')
  await btn(a, '保存修改').click()
  await expect(a.locator('dd').last()).toHaveText('5,000 日元')
  await b.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(btn(b, '保存修改')).toBeDisabled()
  await expect(b.locator('#name')).toHaveValue('乙')
  await expect(b.locator('#budgetInput')).toHaveValue('100')
  await btn(b, '按最新版重新编辑').click()
  await expect(b.locator('#budgetInput')).toHaveValue('5000')
  await b.locator('#name').fill('乙')
  await btn(b, '保存修改').click()
  await expect(b.locator('h1')).toHaveText('乙')
  expect(await replay(a, await original)).toEqual({ projectId: id, committedVersion: 2 })
  expect(await (await a.request.get('/api/projects/' + id)).json()).toMatchObject({
    version: 3,
    budgetJpy: 5000,
    name: '乙',
  })
})

test('AC-10 刷新后核对旧请求遇到写锁，仍须按新版重新编辑', async ({ page, app, baseURL }) => {
  const id = await app.seed(complete)
  const api = '/api/projects/' + id
  await edit(page, id)
  await page.locator('#name').fill('待核对的名称')
  await page.route('**' + api, (route) => route.abort(), { times: 1 })
  await btn(page, '保存修改').click()
  await expect(btn(page, '重试核对')).toBeVisible()

  const other = await page.request.put(api, {
    headers: { Origin: baseURL!, 'Idempotency-Key': crypto.randomUUID() },
    data: { expectedVersion: 1, fields: { ...complete, budgetInput: '5000' } },
  })
  expect(await other.json()).toEqual({ projectId: id, committedVersion: 2 })
  await page.reload()
  await expect(btn(page, '重试核对')).toBeVisible()
  app.db.exec('BEGIN IMMEDIATE')
  try {
    const response = page.waitForResponse((r) => r.request().method() === 'PUT')
    await btn(page, '重试核对').click()
    expect(await (await response).json()).toMatchObject({ code: 'WRITE_FAILED' })
  } finally {
    app.db.exec('ROLLBACK')
  }
  await expect(btn(page, '按最新版重新编辑')).toBeVisible()
  await expect(page.locator('#name')).toHaveValue('待核对的名称')
  await expect(btn(page, '保存修改')).toBeDisabled()
  await btn(page, '按最新版重新编辑').click()
  await expect(page.locator('#budgetInput')).toHaveValue('5000')
  await page.locator('#name').fill('待核对的名称')
  await btn(page, '保存修改').click()
  await expect(page.locator('h1')).toHaveText('待核对的名称')
  expect(await (await page.request.get(api)).json()).toMatchObject({ version: 3, budgetJpy: 5000 })
  expect(app.counts()).toEqual({ projects: 1, receipts: 3 })
})
