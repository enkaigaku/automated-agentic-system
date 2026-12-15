import { test, expect, complete } from './fixtures'

test('T025 从临时目录用包装脚本重启后可读取原项目', async ({ app, page }) => {
  const id = await app.seed(complete)
  await app.restart()
  await page.goto('/projects/' + id)
  await expect(page.locator('h1')).toHaveText(complete.name)
  await expect(page.locator('dd').last()).toHaveText('100 日元')
})

test('T025 五项操作、错误 JSON 和移动端直接打开', async ({ page: p, app, baseURL }) => {
  const id = await app.seed(complete)
  const path = '/api/projects/' + id
  const headers = () => ({ Origin: baseURL!, 'Idempotency-Key': crypto.randomUUID() })
  const list = await p.request.get('/api/projects')
  expect(await list.json()).toMatchObject([{ id }])
  const data = { expectedVersion: 1, fields: complete }
  const invalid = await p.request.put(path, {
    headers: headers(),
    data: { ...data, fields: { ...complete, budgetInput: '-1' } },
  })
  expect(invalid.status()).toBe(422)
  expect(await invalid.json()).toMatchObject({ code: 'INVALID_FIELDS' })
  const update = await p.request.put(path, { headers: headers(), data })
  expect(await update.json()).toEqual({ projectId: id, committedVersion: 2 })
  const conflict = await p.request.put(path, { headers: headers(), data })
  expect(conflict.status()).toBe(409)
  expect(await conflict.json()).toMatchObject({ code: 'VERSION_CONFLICT' })
  const archive = await p.request.post(path + '/archive', {
    headers: headers(),
    data: { expectedVersion: 2 },
  })
  expect(await archive.json()).toEqual({ projectId: id, committedVersion: 3 })
  await p.setViewportSize({ width: 375, height: 800 })
  for (const [url, selector] of [
    ['/projects?archived=true', '.row'],
    ['/projects/' + id, '.details'],
    ['/projects/new', '#name'],
  ]) {
    await p.goto(url)
    await p.reload()
    await expect(p.locator(selector)).toBeVisible()
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  }
})
