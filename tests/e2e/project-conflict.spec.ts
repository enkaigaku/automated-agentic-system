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
