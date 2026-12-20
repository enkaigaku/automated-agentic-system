import { btn, complete, expect } from './fixtures'
import { test, approve } from './planning-fixtures'
import { bill, billing, inputPlan, measured, profile } from '../planning/provider'

const result = { kind: 'result' as const, content: inputPlan }

test('AC-01/02/17 关闭零调用，重报 65，按原报价 61 预留，重启后只扣 31', async ({
  app,
  page,
  planning: p,
}) => {
  const id = await app.seed({ ...complete, budgetInput: '5000' })
  p.provider.config = billing('JPY', '100')
  p.provider.events = [{ kind: 'failed', reason: 'NO_RESULT' }, bill('100')]
  await p.service.run(id, p.reserve(id))
  p.provider.config = billing('USD', '0.401')
  await p.open(page, id)
  await expect(page.locator('.amount')).toHaveText('4,900 日元')
  const quote = btn(page, '获取报价')
  await quote.click()
  await expect(page.locator('.quote-total')).toContainText('61 日元')
  p.provider.config = billing('USD', '0.401', '160')
  await page.getByRole('checkbox').check()
  await btn(page, '授权并生成').click()
  await expect(page.getByRole('alert')).toContainText('报价已变化')
  await quote.click()
  await expect(page.locator('.quote-total')).toContainText('65 日元')
  await page.keyboard.press('Escape')
  await expect(page.getByText(/已拒绝报价/)).toBeVisible()
  expect(p.provider.calls).toBe(1)
  expect(p.view(id).budget.reservedJpy).toBe(0)
  p.provider.config = billing('USD', '0.401')
  await quote.click()
  await approve(page)
  await expect(page.locator('.amount')).toHaveText('4,839 日元')
  const rid = p.view(id).requests[0].requestId
  p.provider.events = [{ kind: 'unknown' }]
  await p.service.run(id, rid)
  p.provider.config = billing('USD', '0.401', '160')
  await app.restart()
  p.provider.events = [bill('0.201', 'USD'), result, bill('0.201', 'USD')]
  await p.service.inspect(id, rid)
  await page.reload()
  await expect(page.locator('.amount')).toHaveText('4,869 日元')
  await expect(page.locator('.ledger-entry').first()).toContainText('实际账单0.201 USD')
  expect(p.provider.calls).toBe(2)
  expect(p.view(id).budget).toMatchObject({ settledJpy: 131, reservedJpy: 0 })
})

test('AC-04/16 余额差一日元，双窗口竞争最后 61 日元，实付 62 分列超额与缺口', async ({
  app,
  page,
  planning: p,
}) => {
  const low = await app.seed({ ...complete, budgetInput: '60' })
  p.provider.config = billing('JPY', '61')
  await p.open(page, low)
  await btn(page, '获取报价').click()
  await expect(page.getByRole('dialog')).toContainText('还差 1 日元')
  await page.getByRole('checkbox').check()
  await expect(btn(page, '授权并生成')).toBeDisabled()
  await btn(page, '拒绝报价').click()
  await expect(page.getByText(/已拒绝报价/)).toBeVisible()
  expect(p.view(low).requests).toHaveLength(0)
  const id = await app.seed({ ...complete, budgetInput: '61' })
  await page.goto('/projects/' + id + '/planning')
  const other = await page.context().newPage()
  await p.open(other, id)
  const pages = [page, other]
  for (const tab of pages) {
    await btn(tab, '获取报价').click()
    await tab.getByRole('checkbox').check()
  }
  await Promise.all(pages.map((tab) => btn(tab, '授权并生成').click()))
  await expect.poll(() => p.view(id).requests.length).toBe(1)
  expect(p.view(id).budget).toMatchObject({ reservedJpy: 61, availableJpy: 0 })
  const rid = p.view(id).requests[0].requestId
  p.provider.events = [result, bill('62'), bill('62')]
  await p.service.run(id, rid)
  await page.reload()
  await expect(page.locator('.amount')).toHaveText('0 日元')
  await expect(page.locator('aside')).toContainText('项目缺口1 日元')
  await expect(page.locator('.ledger-entry')).toContainText('本次超额1 日元')
  expect(p.provider.calls).toBe(1)
  expect(() => p.reserve(id)).toThrow(/余额不足/)
  expect(p.view(id).requests).toHaveLength(1)
})

test('AC-12/19 估算不扣费，费用未知时可编辑，补充实际账单不重复扣减', async ({
  app,
  page,
  planning: p,
}) => {
  const id = await app.seed(complete)
  const rid = p.reserve(id)
  p.provider.events = [{ kind: 'progress', estimateJpy: 12 }, result]
  await p.service.run(id, rid)
  await p.open(page, id)
  const ledger = page.locator('.ledger-entry')
  await expect(ledger).toContainText('累计估算12 日元')
  await expect(ledger).toContainText('费用待核对')
  await expect(btn(page, '重新生成')).toBeDisabled()
  await expect(btn(page, '编辑计划')).toBeEnabled()
  expect(p.view(id).budget).toMatchObject({ settledJpy: 0, reservedJpy: 30 })
  p.provider.events = [measured, measured]
  await p.service.inspect(id, rid)
  await btn(page, '刷新规划').click()
  await expect(ledger).toContainText('订阅折算18 日元')
  await expect(ledger).toContainText('实际账单未提供')
  await expect(btn(page, '重新生成')).toBeEnabled()
  p.provider.events = [bill('0.20', 'USD')]
  await p.service.inspect(id, rid)
  await page.reload()
  await expect(ledger).toContainText('实际账单0.20 USD')
  await expect(page.locator('.amount')).toHaveText('82 日元')
  expect(p.provider.calls).toBe(1)
})

for (const [estimate, paid] of [
  [60, 58],
  [67, 58],
  [67, 67],
]) {
  test(
    'AC-23/24 停止估算 ' + estimate + '，迟到实付 ' + paid,
    async ({ app, page, planning: p }) => {
      const id = await app.seed(complete)
      p.provider.config = billing('JPY', '60')
      const rid = p.reserve(id)
      p.provider.events = [
        { kind: 'progress', estimateJpy: 45 },
        { kind: 'progress', estimateJpy: estimate },
        result,
      ]
      await p.service.run(id, rid)
      await p.open(page, id)
      const ledger = page.locator('.ledger-entry')
      await expect(ledger).toContainText('达到费用软上限')
      await expect(ledger).toContainText('预留中60 日元')
      await expect(page.locator('.amount')).toHaveText('40 日元')
      await expect(btn(page, '获取报价')).toBeDisabled()
      expect(p.provider.aborted).toBe(true)
      p.provider.events = [result, bill(String(paid)), bill(String(paid))]
      await p.service.inspect(id, rid)
      p.provider.config = structuredClone(profile)
      await btn(page, '刷新规划').click()
      await expect(ledger).toContainText('本次超额' + Math.max(0, paid - 60) + ' 日元')
      await expect(page.locator('.amount')).toHaveText(100 - paid + ' 日元')
      await btn(page, '获取报价').click()
      await expect(page.locator('.quote-total')).toContainText('30 日元')
      await expect(btn(page, '授权并生成')).toBeDisabled()
      expect(p.view(id).versions).toHaveLength(0)
      expect(p.provider.calls).toBe(1)
    },
  )
}

test('AC-01/03 正式构建拒绝缺项、未准入报价与浏览器事件注入', async ({ app, page, baseURL }) => {
  for (const fields of [undefined, complete]) {
    const id = await app.seed(fields)
    const url = '/api/projects/' + id + '/planning'
    const headers = { Origin: baseURL!, 'Idempotency-Key': crypto.randomUUID() }
    const quote = await page.request.post(url + '/quotes', {
      headers,
      data: { projectVersion: 1, plan: null },
    })
    expect(quote.status()).toBe(fields ? 503 : 422)
    expect(await quote.json()).toMatchObject(
      fields
        ? { code: 'PROVIDER_UNAVAILABLE' }
        : {
            code: 'INCOMPLETE_PROJECT',
            fields: [{ path: 'objective' }, { path: 'scope' }, { path: 'budgetJpy' }],
          },
    )
    const events = await page.request.post(url + '/events', { headers, data: bill('1') })
    expect([404, 405]).toContain(events.status())
    const read = await page.request.get(url)
    expect(await read.json()).toMatchObject({
      availability: { enabled: false },
      requests: [],
      versions: [],
      budget: { reservedJpy: 0, settledJpy: 0 },
    })
  }
})
