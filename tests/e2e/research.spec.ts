import { researchView } from '../../packages/planning/src'
import { writeProject } from '../../packages/database/src'
import { researchService } from '../../packages/database/src/research'
import { localResearch } from '../../packages/agent-runtime/src/research'
import { test } from './planning-fixtures'
import { complete, btn, expect } from './fixtures'

test('003 AC-03 正式入口确认后检索，刷新与窄屏', async ({ planning, app, page }) => {
  const id = await app.seed(complete)
  await planning.service.run(id, planning.reserve(id))
  planning.service.write(id, crypto.randomUUID(), 'confirm', planning.view(id).basis)
  await page.goto('/projects/' + id)
  await page.getByRole('link', { name: '研究执行' }).click()
  await page.getByLabel('资料标题').fill('人口统计表')
  await page.getByLabel('原文网址').fill('https://example.org/a')
  await page.getByLabel('页码、行号或段落').fill('第 3 行')
  await page.getByLabel('原文摘录').fill('甲地区 2022 年独居老人占当地 65 岁及以上人口的 20%')
  await page.getByLabel('检索词 1').fill('独居老人')
  await expect(btn(page, '启动研究')).toBeDisabled()
  await page.getByLabel('双路并行调研').check()
  await page.getByLabel('我同意本次检索与读取范围').check()
  await btn(page, '提交待审批').click()
  await expect(page.getByText('待审批 1 项', { exact: false })).toBeVisible()
  await btn(page, '批准并执行').click()
  await expect(page.getByText('全部任务已处理')).toBeVisible()
  await page.reload()
  await expect(page.getByText(/双路调研 → 本地核查/)).toBeVisible()
  await expect(page.getByRole('heading', { name: '研究报告' })).toBeVisible()
  await page.locator('.report a').first().click()
  await expect(page.locator('.library :target')).toContainText('人口统计表')
  await expect(page.getByText(/2 次检索 · 已用 0 日元/)).toBeVisible()
  await expect(page.getByText(/甲地区 2022 年/).first()).toBeVisible()
  await expect(page.getByText(/1 个独立出处/)).toBeVisible()
  await expect(page.locator('.library a').first()).toHaveAttribute('href', 'https://example.org/a')
  await page.getByText('采集路径 · 1 次').click()
  await expect(page.locator('.library details')).toContainText('查找两年的人口原表')
  await page.getByText('逐条核查').click()
  await expect(page.locator('.checks')).toContainText('当地65岁及以上人口')
  await expect(page.locator('.checks')).toContainText('付费意愿待核实')
  await page.getByText('调整总预算', { exact: true }).click()
  await page.getByLabel('新预算（日元）').fill('7001')
  await btn(page, '确认调整').click()
  await expect(page.getByText(/项目总额 7001/)).toBeVisible()
  await page.setViewportSize({ width: 375, height: 812 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
})

test('007 AC-02 暂停后重启从检查点继续', async ({ app, planning, page }) => {
  const id = await app.seed(complete)
  await planning.service.run(id, planning.reserve(id))
  planning.service.write(id, crypto.randomUUID(), 'confirm', planning.view(id).basis)
  const runId = crypto.randomUUID()
  const worker = researchService(planning.db, localResearch)
  worker.command(id, {
    op: 'start',
    runId,
    basis: planning.view(id).basis,
    tool: 'local',
    queries: ['表', 'x'],
    sources: [{ title: '表', url: 'https://example.org/a', text: '样例', locator: '第 2 行' }],
    limit: 0,
    price: 0,
    consent: true,
  })
  worker.command(id, { op: 'pause', runId, round: 0 })
  await worker.idle()
  await app.restart()
  await page.goto('/projects/' + id + '/research')
  await page.getByText('继续研究', { exact: true }).click()
  await btn(page, '确认范围并继续').click()
  await expect(page.getByText('全部任务已处理')).toBeVisible()
  await expect(page.getByText(/从检查点继续/)).toBeVisible()
  expect(worker.read(id).runs).toHaveLength(1)
})

test('003 AC-01 刷新后的新项目版本不得沿用旧授权', async ({ planning, app, page }) => {
  const id = await app.seed(complete)
  await planning.service.run(id, planning.reserve(id))
  planning.service.write(id, crypto.randomUUID(), 'confirm', planning.view(id).basis)
  await page.goto('/projects/' + id + '/research')
  const consent = page.getByLabel('我同意本次检索与读取范围')
  await consent.check()
  writeProject(planning.db, {
    action: 'update',
    key: crypto.randomUUID(),
    target: id,
    body: {
      expectedVersion: planning.view(id).basis.projectVersion,
      fields: { ...complete, name: '新项目名', budgetInput: '5001' },
    },
  })
  await btn(page, '刷新').click()
  await expect(page.getByText('新项目名', { exact: true })).toBeVisible()
  await expect(consent).not.toBeChecked()
})

test('003 AC-03 拒绝非本机请求，进度轮询断线后恢复', async ({ app, planning, page }) => {
  const id = await app.seed(complete)
  await planning.service.run(id, planning.reserve(id))
  planning.service.write(id, crypto.randomUUID(), 'confirm', planning.view(id).basis)
  const api = '/api/projects/' + id + '/research'
  expect(
    (await page.request.post(api, { headers: { origin: 'https://example.org' } })).status(),
  ).toBe(403)
  expect((await page.request.get(api + '?foo=1')).status()).toBe(403)
  expect((await page.request.get(api, { headers: { host: 'example.org' } })).status()).toBe(403)
  const original = await page.request.get(api)
  expect(original.ok()).toBe(true)
  const before = researchView.parse(await original.json())
  await page.goto('/projects/' + id + '/research')
  await page.getByLabel('资料标题').fill('资料')
  await page.getByLabel('原文网址').fill('https://example.org/a')
  await page.getByLabel('页码、行号或段落').fill('导语')
  await page.getByLabel('原文摘录').fill('内容')
  await page.getByLabel('我同意本次检索与读取范围').check()
  let fails = 0
  await page.route('**' + api, async (route) => {
    if (route.request().method() === 'POST') {
      const res = await route.fetch()
      const body = researchView.parse(await res.json())
      expect(body.runs).toHaveLength(before.runs.length + 1)
      body.runs[0].state = 'running'
      await route.fulfill({ json: body })
    } else if (!fails++) await route.abort()
    else await route.continue()
  })
  await btn(page, '启动研究').click()
  await expect(page.getByText('全部任务已处理')).toBeVisible({ timeout: 10000 })
  expect(fails).toBeGreaterThan(1)
})

test('003 AC-03 终态与来源限制提示', async ({ planning, app, page }) => {
  const id = await app.seed(complete)
  await planning.service.run(id, planning.reserve(id))
  planning.service.write(id, crypto.randomUUID(), 'confirm', planning.view(id).basis)
  const api = '/api/projects/' + id + '/research'
  await page.goto('/projects/' + id + '/research')
  await expect(btn(page, '刷新')).toBeVisible()
  await page.route('**' + api, (route) => route.fulfill({ status: 403, body: '' }), { times: 1 })
  await btn(page, '刷新').click()
  await expect(page.getByRole('alert')).toContainText('请从本机地址打开')
  const view = researchView.parse(await (await page.request.get(api)).json())
  if (!view.plan) throw Error()
  const first = view.plan.content.questions[0]
  first.tasks = Array.from({ length: 81 }, (_, i) => ({ ...first.tasks[0], id: 'extra' + i }))
  await page.route('**' + api, (route) => route.fulfill({ json: view }), { times: 1 })
  await btn(page, '刷新').click()
  await expect(page.getByText(/最多支持 80 个任务/)).toBeVisible()
  await expect(btn(page, '启动研究')).toHaveCount(0)
})

test('008 AC-02 回车直接启动，仅生成一次授权记录', async ({ planning, app, page }) => {
  const id = await app.seed(complete)
  await planning.service.run(id, planning.reserve(id))
  planning.service.write(id, crypto.randomUUID(), 'confirm', planning.view(id).basis)
  const api = '/api/projects/' + id + '/research'
  await page.goto('/projects/' + id + '/research')
  await page.getByLabel('资料标题').fill('统计')
  await page.getByLabel('原文网址').fill('https://example.org/1')
  await page.getByLabel('页码、行号或段落').fill('导语')
  await page.getByLabel('原文摘录').fill('内容')
  await page.getByLabel('我同意本次检索与读取范围').check()
  await page.getByLabel('检索词 1').press('Enter')
  await expect(page.getByText('全部任务已处理')).toBeVisible()
  const view = researchView.parse(await (await page.request.get(api)).json())
  expect(view.runs).toMatchObject([{ decision: { choice: 'approve' }, calls: 2 }])
  expect(view.runs[0].grant.review).toBeUndefined()
})

test('009 AC-02 暂停后撤销 MCP，重开可查端点与检索词', async ({ app, planning, page }) => {
  const id = await app.seed(complete)
  await planning.service.run(id, planning.reserve(id))
  planning.service.write(id, crypto.randomUUID(), 'confirm', planning.view(id).basis)
  const runId = crypto.randomUUID()
  const worker = researchService(planning.db, { price: 0, search: () => new Promise(() => {}) })
  worker.command(id, {
    op: 'start',
    runId,
    basis: planning.view(id).basis,
    tool: 'learn',
    sources: [],
    queries: ['Azure Functions', 'Azure SDK'],
    price: 0,
    limit: 0,
    consent: true,
  })
  worker.command(id, { op: 'pause', runId, round: 0 })
  await page.goto('/projects/' + id + '/research')
  await btn(page, '撤销 MCP 访问').click()
  await expect(page.getByText(/已撤销 Microsoft Learn/)).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: /已撤销访问/ })).toBeVisible()
  await page.getByText('运行记录', { exact: true }).click()
  await expect(page.getByText('learn.microsoft.com/api/mcp · microsoft_docs_search')).toBeVisible()
  await expect(page.getByText(/Azure Functions/).first()).toBeVisible()
  expect(worker.read(id).runs[0]).toMatchObject({ state: 'revoked', calls: 1, records: [] })
})
