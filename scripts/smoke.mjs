// Only for a fresh, disposable Compose project in CI. Never authorize a real provider.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

const origin = 'http://127.0.0.1:3000'
const base = origin + '/api/projects'
async function request(url, body, status = 200) {
  const response = await fetch(
    url,
    body
      ? {
          method: 'POST',
          headers: {
            origin,
            'content-type': 'application/json',
            'idempotency-key': crypto.randomUUID(),
          },
          body: JSON.stringify(body),
        }
      : {},
  )
  assert.equal(response.status, status)
  return response.json()
}
const page = await fetch(origin + '/projects')
assert.match(await page.text(), /模拟工作区/)
const { projectId } = await request(
  base,
  {
    name: '本地验证',
    topic: '模拟主题',
    objective: '模拟目标',
    scope: '模拟范围',
    budgetInput: '100',
  },
  200,
)
const url = base + '/' + projectId + '/planning'
const { basis } = await request(url)
const quote = await request(url + '/quotes', basis, 201)
assert.equal(quote.model, 'mock-local')
assert.equal(quote.softLimitJpy, 100)
const authorize = url + '/quotes/' + quote.quoteId + '/authorize'
const riskVersion = 'planning-soft-v1'
await request(authorize, { riskVersion, acceptOverrun: false }, 422)
const { requestId } = await request(authorize, { riskVersion, acceptOverrun: true }, 202)
for (let i = 0; i < 20; i++) {
  const result = await request(url + '/requests/' + requestId)
  if (result.result === 'succeeded') break
  await delay(250)
}
const state = await request(url)
assert.equal(state.versions.length, 1)
assert.equal(state.budget.settledJpy, 3)
console.log('Mock · v1 · 3 JPY')
