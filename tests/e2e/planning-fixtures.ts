import type { Page } from '@playwright/test'
import { planningResponse } from '../../apps/web/src/server/planning-http.server'
import { openDatabase, planningService, type Database } from '../../packages/database/src'
import { quoteSchema, requestReceipt, type Overview } from '../../packages/planning/src'
import { acceptance, SyntheticProvider } from '../planning/provider'
import { test as base, btn, expect } from './fixtures'

export async function intercept(
  page: Page,
  worker: Parameters<typeof planningResponse>[0],
  loss?: 'before' | 'after',
) {
  const keys: string[] = []
  await page.route('**/planning**', async (route) => {
    const req = route.request()
    if (!new URL(req.url()).pathname.startsWith('/api/')) return route.fallback()
    const authorizing = req.url().endsWith('/authorize')
    if (authorizing) {
      keys.push(req.headers()['idempotency-key'])
      if (loss === 'before' && keys.length === 1) return route.abort()
    }
    const response = await planningResponse(
      worker,
      new Request(req.url(), {
        method: req.method(),
        headers: await req.allHeaders(),
        body: req.postData(),
      }),
    )
    if (authorizing && loss === 'after') return route.abort()
    return route.fulfill({
      status: response.status,
      headers: { 'content-type': 'application/json' },
      body: await response.text(),
    })
  })

  return keys
}

// Route the real handlers to a local test connection. A test may pause between
// reservation and claim, then run or inspect through a second connection.
export const test = base.extend<{
  planning: {
    db: Database
    provider: SyntheticProvider
    service: ReturnType<typeof planningService>
    view: (id: string) => Overview
    reserve: (id: string) => string
    open: (page: Page, id: string) => Promise<void>
  }
}>({
  planning: async ({ app }, use) => {
    const db = openDatabase(app.dir)
    const other = openDatabase(app.dir)
    const provider = new SyntheticProvider()
    const service = planningService(db, provider)
    const api = planningService(other, provider)
    const view = api.read
    function reserve(id: string) {
      const q = quoteSchema.parse(api.write(id, crypto.randomUUID(), 'quote', view(id).basis))
      return requestReceipt.parse(
        api.write(id, crypto.randomUUID(), 'authorize', acceptance, q.quoteId),
      ).requestId
    }
    async function open(page: Page, id: string) {
      await intercept(page, api)
      await page.goto('/projects/' + id + '/planning')
      await expect(btn(page, '刷新规划')).toBeVisible()
    }
    try {
      await use({ db, provider, service, view, reserve, open })
    } finally {
      other.$client.close()
      db.$client.close()
    }
  },
})

export async function approve(page: Page) {
  await page.getByRole('dialog').getByRole('checkbox').check()
  await btn(page, '授权并生成').click()
  await expect(btn(page, '撤销授权')).toBeVisible()
}
