import { test as base, expect, type Page, type Request } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { receiptSchema } from '../../packages/projects/src'

export { expect }

export const draft = {
  name: '东京独居老人市场',
  topic: '独居人口趋势',
  objective: '',
  scope: '',
  budgetInput: '',
}

export const complete = { ...draft, objective: '预测需求', scope: '东京', budgetInput: '100' }

export const inject =
  "CREATE TRIGGER fault BEFORE INSERT ON project_receipts BEGIN SELECT RAISE(ABORT,'fault'); END"

export const restore = 'DROP TRIGGER fault'

export const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })

export async function fill(p: Page) {
  await p.goto('/projects/new')
  await p.locator('#name').fill(draft.name)
  await p.locator('#topic').fill(draft.topic)
}

export async function edit(p: Page, id: string) {
  await p.goto('/projects/' + id)
  await btn(p, '编辑项目').click()
}

export async function replay(p: Page, req: Request) {
  const result = await p.request.fetch(req.url(), {
    method: req.method(),
    headers: {
      origin: new URL(req.url()).origin,
      'content-type': 'application/json',
      'idempotency-key': req.headers()['idempotency-key'],
    },
    data: req.postData() ?? undefined,
  })
  expect(result.status()).toBe(200)
  return receiptSchema.parse(await result.json())
}

type App = {
  dir: string
  restart: () => Promise<void>
  db: DatabaseSync
  seed: (input?: typeof draft) => Promise<string>
  counts: () => unknown
}

export const test = base.extend<{ app: App }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires destructuring even without dependencies.
  baseURL: async ({}, use) => {
    const server = createServer().listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('No free port')
    server.close()
    await once(server, 'close')
    await use('http://127.0.0.1:' + address.port)
  },
  app: [
    async ({ baseURL, context }, use) => {
      const origin = baseURL!
      const dir = mkdtempSync(join(tmpdir(), 'research-e2e-'))
      const blocked: string[] = []
      await context.route('**/*', (route) => {
        const url = new URL(route.request().url())
        if (url.origin === origin) return route.continue()
        blocked.push(url.origin)
        return route.abort()
      })
      let child: ChildProcess | undefined
      async function stop() {
        if (child?.exitCode === null && child.signalCode === null) {
          child.kill()
          await once(child, 'exit')
        }
      }
      async function start(cwd: string, entry = 'apps/web/.output/server/index.mjs') {
        child = spawn(
          process.execPath,
          ['--import', resolve('tests/e2e/offline.mjs'), resolve(entry)],
          {
            cwd,
            env: {
              PATH: process.env.PATH,
              NITRO_HOST: '127.0.0.1',
              NITRO_PORT: new URL(origin).port,
              RESEARCH_OS_DATA_DIR: dir,
            },
          },
        )
        child.stdout?.resume()
        child.stderr?.on('data', (chunk) => {
          const line = String(chunk)
          if (line.includes('Blocked outbound')) blocked.push(line)
          else console.error(line)
        })
        await expect
          .poll(() =>
            fetch(origin + '/api/projects', { headers: { Connection: 'close' } })
              .then((r) => r.status)
              .catch(() => 0),
          )
          .toBe(200)
      }
      let db: DatabaseSync | undefined
      try {
        await start(process.cwd())
        db = new DatabaseSync(join(dir, 'projects.sqlite'))
        await use({
          dir,
          db,
          restart: async () => {
            await stop()
            await start(dir, 'tests/e2e/start-server.mjs')
          },
          counts: () =>
            db!
              .prepare(
                'SELECT (SELECT COUNT(*) FROM projects) AS projects, COUNT(*) AS receipts FROM project_receipts',
              )
              .get(),
          seed: async (input = draft) => {
            const result = await context.request.post(origin + '/api/projects', {
              headers: {
                Origin: origin,
                Connection: 'close',
                'Idempotency-Key': crypto.randomUUID(),
              },
              data: input,
            })
            expect(result.status()).toBe(200)
            return receiptSchema.parse(await result.json()).projectId
          },
        })
      } finally {
        try {
          await context.close()
        } finally {
          db?.close()
          await stop()
          rmSync(dir, { recursive: true, force: true })
        }
        expect(blocked).toEqual([])
      }
    },
    { auto: true },
  ],
})
