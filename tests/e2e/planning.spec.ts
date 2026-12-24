import { apiProfile, units } from '../planning/api-profile'
import { inputPlan, SyntheticProvider, acceptance } from '../planning/provider'
import { identity, type Provider } from '../../packages/planning/src'
import type { Page } from '@playwright/test'
import { openDatabase, planningService, writeProject } from '../../packages/database/src'
import { quoteSchema, requestReceipt } from '../../packages/planning/src'
import { intercept } from './planning-fixtures'
import { createPlanningWorker } from '../../apps/web/src/server/planning-worker.server'
import { btn, test, expect, complete } from './fixtures'

async function seed(dir: string, id: string, dispatch = true) {
  const db = openDatabase(dir)
  try {
    const service = planningService(db, new SyntheticProvider())
    const quote = quoteSchema.parse(
      service.write(id, crypto.randomUUID(), 'quote', service.read(id).basis),
    )
    const receipt = requestReceipt.parse(
      service.write(id, crypto.randomUUID(), 'authorize', acceptance, quote.quoteId),
    )
    if (dispatch) await service.run(id, receipt.requestId)
  } finally {
    db.$client.close()
  }
}
async function visit(page: Page, id: string) {
  await page.goto('/projects/' + id)
  await page.getByRole('link', { name: '研究规划' }).click({ timeout: 4500 })
  await expect(page.getByRole('heading', { name: '研究规划', exact: true })).toBeVisible()
}

test('规划 · 缺项、正式通道禁用与窄屏', async ({ app, page }) => {
  const id = await app.seed()
  await page.setViewportSize({ width: 375, height: 812 })
  await visit(page, id)
  await expect(page.getByText(/请补齐/)).toBeVisible()
  await expect(btn(page, '获取报价')).toBeDisabled()
  await expect(page.getByText(/尚无已验证/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
})
test('规划 · 报价、拒绝、明确授权和丢失回执后只读恢复', async ({ app, page }) => {
  const id = await app.seed(complete)
  const db = openDatabase(app.dir)
  const provider = new SyntheticProvider()
  const worker = createPlanningWorker(db, provider)
  try {
    const keys = await intercept(page, worker, 'after')
    await visit(page, id)
    await btn(page, '获取报价').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText(/30 日元/).first()).toBeVisible()
    await expect(btn(page, '授权并生成')).toBeDisabled()
    await btn(page, '拒绝报价').click()
    await expect(dialog).toHaveCount(0)
    expect(provider.calls).toBe(0)
    await btn(page, '获取报价').click()
    await dialog.getByRole('checkbox').check()
    await btn(page, '授权并生成').click()
    await expect(page.getByText(/提交结果未知/).first()).toBeVisible()
    await page.reload()
    await expect(page.getByText('人口占比如何变化？')).toBeVisible()
    expect(keys).toHaveLength(1)
    expect(provider.calls).toBe(1)
  } finally {
    await worker.close()
    db.$client.close()
  }
})
test('规划 · 正式接口编辑、删除取消、确认后分版与历史只读', async ({ app, page }) => {
  const id = await app.seed(complete)
  await seed(app.dir, id)
  await visit(page, id)
  await page.setViewportSize({ width: 375, height: 812 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
  await btn(page, '编辑计划').click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
  await btn(page, '删除任务').first().click()
  await btn(page, '保存草稿').click()
  await expect(page.getByText('每个问题至少需要一项任务')).toBeVisible()
  await expect(btn(page, '添加任务').first()).toBeFocused()
  await btn(page, '添加任务').first().press('Enter')
  await btn(page, '保存草稿').click()
  await expect(page.getByLabel('要做什么').first()).toBeFocused()
  await btn(page, '删除问题').last().click()
  await expect(page.getByRole('dialog')).toContainText('核对付费意愿调查')
  await btn(page, '取消').click()
  await btn(page, '取消编辑').click()
  await btn(page, '放弃修改').click()
  await btn(page, '确认计划').click()
  await btn(page, '确认此版本').click()
  await expect(page.getByText('已确认', { exact: true }).first()).toBeVisible()
  await btn(page, '编辑计划').click()
  await page.getByLabel('研究问题 1', { exact: true }).fill('新的研究问题')
  await btn(page, '保存草稿').click()
  await expect(page.getByText('新的研究问题')).toBeVisible()
  await app.restart()
  await page.reload()
  await page.getByRole('button', { name: /v1 .*历史/ }).click()
  await expect(page.getByText('人口占比如何变化？')).toBeVisible()
  await expect(btn(page, '编辑计划')).toHaveCount(0)
})

test('规划 · 双窗口冲突保留输入，离开可取消', async ({ app, page }) => {
  const id = await app.seed(complete)
  await seed(app.dir, id)
  await visit(page, id)
  await btn(page, '编辑计划').click()
  const local = page.getByLabel('研究问题 1', { exact: true })
  await local.fill('未保存的输入')
  await page.getByRole('link', { name: complete.name }).click()
  await btn(page, '继续编辑').click()
  await expect(local).toHaveValue('未保存的输入')
  const other = await page.context().newPage()
  await other.goto('/projects/' + id + '/planning')
  await btn(other, '编辑计划').click()
  await other.getByLabel('研究问题 1', { exact: true }).fill('另一窗口已保存')
  await btn(other, '保存草稿').click()
  await expect(other.getByText('另一窗口已保存')).toBeVisible()
  await page.bringToFront()
  await btn(page, '刷新规划').click()
  await expect(page.getByText(/项目或计划已更新/)).toBeVisible()
  await expect(local).toHaveValue('未保存的输入')
  await expect(btn(page, '保存草稿')).toBeDisabled()
  await page.getByText('对照最新内容').click()
  await expect(page.getByText('另一窗口已保存')).toBeVisible()
})

test('规划 · 研究范围变更后对照旧输入，归档只读', async ({ app, page }) => {
  const id = await app.seed(complete)
  await seed(app.dir, id)
  const db = openDatabase(app.dir)
  try {
    await visit(page, id)
    await btn(page, '编辑计划').click()
    writeProject(db, {
      action: 'update',
      target: id,
      key: crypto.randomUUID(),
      body: { expectedVersion: 1, fields: { ...complete, scope: '新范围' } },
    })
    await btn(page, '刷新规划').click()
    await expect(page.getByText(/项目或计划已更新/)).toBeVisible()
    await expect(page.getByLabel('研究问题 1', { exact: true })).toBeDisabled()
    await btn(page, '取消编辑').click()
    await page.getByRole('button', { name: /v1 .*已失效/ }).click()
    await expect(page.getByText(complete.scope, { exact: true })).toBeVisible()
    await expect(page.getByText('研究范围已变更')).toBeVisible()
    await page.getByText('查看当前研究资料').click()
    await expect(page.getByText('新范围')).toBeVisible()
    await expect(btn(page, '编辑计划')).toHaveCount(0)
    writeProject(db, {
      action: 'archive',
      target: id,
      key: crypto.randomUUID(),
      body: { expectedVersion: 2 },
    })
    await page.reload()
    await expect(page.getByText(/项目已归档/)).toBeVisible()
    await expect(btn(page, '获取报价')).toHaveCount(0)
    await page.getByRole('button', { name: /v1 ·/ }).click()
    await expect(page.getByText('人口占比如何变化？')).toBeVisible()
    await expect(btn(page, '编辑计划')).toHaveCount(0)
  } finally {
    db.$client.close()
  }
})

test('规划 · 授权未送达，核对后需再次手动接受风险，重新生成保留旧版', async ({ app, page }) => {
  const id = await app.seed(complete)
  await seed(app.dir, id)
  const db = openDatabase(app.dir)
  const provider = new SyntheticProvider()
  const worker = createPlanningWorker(db, provider)
  try {
    const keys = await intercept(page, worker, 'before')
    await visit(page, id)
    await btn(page, '重新生成').click()
    const modal = page.getByRole('dialog')
    await expect(modal).toContainText('v1 将转入只读历史')
    await modal.getByRole('checkbox').check()
    await btn(page, '授权并生成').click()
    await btn(page, '核对提交结果').click()
    await expect(modal).toHaveAccessibleName('核对原授权')
    await expect(btn(page, '继续提交原授权')).toBeDisabled()
    expect(provider.calls).toBe(0)
    expect(keys).toHaveLength(1)
    await modal.getByRole('checkbox').check()
    await btn(page, '继续提交原授权').click()
    await expect(page.getByRole('button', { name: /v2 · 草稿/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /v1 · 历史版本/ })).toBeVisible()
    expect(keys).toEqual([keys[0], keys[0]])
    expect(provider.calls).toBe(1)
    await expect(page.locator('.ledger-entry').first()).toContainText(
      '已授权 · offline-test · 配置 1',
    )
    await expect(page.locator('.ledger-entry').first()).toContainText('订阅折算')
    await expect(page.locator('.ledger-entry').first()).toContainText('实际账单未提供')
  } finally {
    await worker.close()
    db.$client.close()
  }
})

test('规划 · 领取前撤销释放预留，不产生计划', async ({ app, page }) => {
  const id = await app.seed(complete)
  await seed(app.dir, id, false)
  await visit(page, id)
  await expect(page.getByText('70 日元', { exact: true })).toBeVisible()
  await btn(page, '撤销授权').click()
  await expect(page.getByText(/已取消 · 已释放/)).toBeVisible()
  await expect(page.getByText('100 日元', { exact: true })).toBeVisible()
  await expect(page.getByText('还没有研究计划')).toBeVisible()
})

test('002A API 用量成本与账单分列，拒绝零调用，确认后创建一版', async ({ app, page }) => {
  const id = await app.seed(complete),
    db = openDatabase(app.dir)
  let forwards = 0
  const provider: Provider = {
    id: 'test-gateway',
    capabilities: () => ({ enabled: true, config: apiProfile }),
    async *generate(t, _, forward, complete) {
      for (const [x, y] of [
        [1001, 0],
        [1005, 2],
      ]) {
        const call = crypto.randomUUID()
        if (!forward(forwards ? 16 : 0, call)) return
        forwards++
        complete?.(call, 'msg_' + forwards, units(x, y))
      }
      yield await Promise.resolve({
        ...identity(t),
        eventId: crypto.randomUUID(),
        occurredAt: new Date().toISOString(),
        signal: { kind: 'result', content: inputPlan },
      })
    },
    inspect() {
      throw Error('unexpected inspection')
    },
  }
  const worker = createPlanningWorker(db, provider)
  try {
    await intercept(page, worker)
    await visit(page, id)
    await btn(page, '获取报价').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('API 用量成本')
    await expect(dialog).toContainText('61 日元')
    await btn(page, '拒绝报价').click()
    await expect(dialog).toHaveCount(0)
    expect(forwards).toBe(0)
    await btn(page, '获取报价').click()
    await dialog.getByRole('checkbox').check()
    await btn(page, '授权并生成').click()
    await expect(page.getByText('人口占比如何变化？')).toBeVisible()
    await page.reload()
    const ledger = page.locator('.ledger-entry')
    await expect(ledger).toContainText('API 用量成本31 日元')
    await expect(ledger).toContainText('实际账单未提供')
    expect(forwards).toBe(2)
    expect(worker.read(id).versions).toHaveLength(1)
  } finally {
    await worker.close()
    db.$client.close()
  }
})

for (const issue of ['CONNECT_REFUSED', 'NETWORK_UNKNOWN'] as const) {
  test('AC-L2 连接失败后显示处置方式 ' + issue, async ({ app, page }) => {
    const id = await app.seed(complete),
      db = openDatabase(app.dir)
    const worker = createPlanningWorker(db, {
      id: 'test-gateway',
      capabilities: () => ({ enabled: true, config: apiProfile }),
      async *generate(t, _, forward) {
        const callId = crypto.randomUUID()
        forward(0, callId)
        forward(null, undefined, { callId, issue })
        yield await Promise.resolve({
          ...identity(t),
          eventId: crypto.randomUUID(),
          occurredAt: new Date().toISOString(),
          signal: { kind: 'failed', reason: 'INTERRUPTED' },
        })
      },
      inspect() {
        throw Error('unexpected inspection')
      },
    })
    try {
      await intercept(page, worker)
      await visit(page, id)
      await btn(page, '获取报价').click()
      await page.getByRole('checkbox').check()
      await btn(page, '授权并生成').click()
      const ledger = page.locator('.ledger-entry')
      const released = issue === 'CONNECT_REFUSED'
      await expect(ledger).toContainText(released ? '连接未建立' : '送达情况未知')
      await expect(ledger).toContainText(released ? '已释放' : '核对服务商记录')
      await expect(ledger).toContainText(released ? '预留中0 日元' : '预留中61 日元')
      if (released) await expect(btn(page, '获取报价')).toBeEnabled()
      else await expect(btn(page, '获取报价')).toBeDisabled()
    } finally {
      await worker.close()
      db.$client.close()
    }
  })
}
