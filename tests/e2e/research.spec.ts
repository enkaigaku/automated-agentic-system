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
  await page.getByLabel('我同意本次检索与读取范围').check()
  await btn(page, '启动研究').click()
  await expect(page.getByText('全部任务已处理')).toBeVisible()
  await page.reload()
  await expect(page.getByText(/2 次检索 · 已用 0 日元/)).toBeVisible()
  await expect(page.getByText(/甲地区 2022 年/).first()).toBeVisible()
  await page.setViewportSize({ width: 375, height: 812 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
})
