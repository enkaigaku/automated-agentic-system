import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ESLint } from 'eslint'

const eslint = new ESLint()
const component = 'apps/web/src/features/projects/ProjectPage.tsx'
const domain = 'packages/projects/src/fields.ts'
const server = 'apps/web/src/server/projects.server.ts'

// Use existing paths for TypeScript's project service without writing test files.
async function rules(filePath, source) {
  const [result] = await eslint.lintText(source, { filePath })
  assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages))
  return result.messages.map((m) => m.ruleId)
}

test('页面和领域层不能直接访问数据库，服务端可访问', async () => {
  for (const path of [component, domain]) {
    for (const module of [
      '@research/database',
      'better-sqlite3',
      '../../../packages/database/src',
      '../../database/src',
      '../server/projects.server',
      './database.server',
    ]) {
      assert.deepEqual(await rules(path, "import '" + module + "'"), ['no-restricted-imports'])
    }
  }
  assert.deepEqual(await rules(component, "void import('@research/database')"), [
    'no-restricted-syntax',
  ])
  assert.deepEqual(await rules(server, "import '@research/database'"), [])
})

test('领域层不依赖 UI 框架，业务代码不直接调用模型 SDK', async () => {
  for (const module of ['react', '@tanstack/react-router']) {
    assert.deepEqual(await rules(domain, "import '" + module + "'"), ['no-restricted-imports'])
  }
  for (const path of [domain, component, server]) {
    assert.deepEqual(await rules(path, "import '@anthropic-ai/claude-agent-sdk'"), [
      'no-restricted-imports',
    ])
  }
})

test('类型感知规则拦截未处理的 Promise、显式 any 和不安全断言', async () => {
  const result = await rules(
    domain,
    'Promise.resolve(1); export const f = (x: unknown): any => x as string',
  )
  for (const name of ['no-floating-promises', 'no-explicit-any', 'no-unsafe-type-assertion']) {
    assert.ok(result.includes('@typescript-eslint/' + name), result.join(', '))
  }
})

test('React Hooks 和 TanStack 路由规则对页面生效', async () => {
  const hooks = await rules(component, 'export function Page() { if (location.hash) useState(1) }')
  assert.ok(hooks.includes('react-hooks/rules-of-hooks'))
  const route = await rules(
    'apps/web/src/routes/projects/index.tsx',
    "import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/projects/')({ ssr: false, validateSearch: () => ({}) })",
  )
  assert.ok(route.includes('@tanstack/router/create-route-property-order'))
})

test('export 前后必须空行，可自动修复', async () => {
  const source = 'const a = 1\nexport { a }\nexport const b = 1\n'
  assert.deepEqual(await rules(domain, source), [
    '@stylistic/padding-line-between-statements',
    '@stylistic/padding-line-between-statements',
  ])
  const [fixed] = await new ESLint({ fix: true }).lintText(source, { filePath: domain })
  assert.equal(fixed.output, 'const a = 1\n\nexport { a }\n\nexport const b = 1\n')
})

test('最后一个 import 后必须空行，可自动修复', async () => {
  const source = "import { join } from 'node:path'\njoin()\n"
  assert.deepEqual(await rules(domain, source), ['import-x/newline-after-import'])
  const [fixed] = await new ESLint({ fix: true }).lintText(source, { filePath: domain })
  assert.equal(fixed.output, "import { join } from 'node:path'\n\njoin()\n")
})

test('规划领域不能使用数据库、运行时、SDK 或 UI，运行时不能访问数据库', async () => {
  const planning = 'packages/planning/src/index.ts'
  for (const module of [
    '@research/database',
    '@research/agent-runtime',
    '@anthropic-ai/claude-agent-sdk',
    'react',
  ]) {
    assert.ok(
      (await rules(planning, "import '" + module + "'")).includes('no-restricted-imports'),
      module,
    )
  }
  assert.ok(
    (await rules(component, "void import('@research/agent-runtime')")).includes(
      'no-restricted-syntax',
    ),
  )
  assert.ok(
    (await rules('packages/agent-runtime/src/index.ts', "import '@research/database'")).includes(
      'no-restricted-imports',
    ),
  )
  assert.deepEqual(await rules(server, "import '@research/agent-runtime'"), [])
})

test('仅运行时负责启动隔离子进程，页面、领域、Web 组装和数据库均不能绕过', async () => {
  for (const file of [
    component,
    domain,
    server,
    'packages/planning/src/index.ts',
    'packages/database/src/open.ts',
  ]) {
    assert.ok((await rules(file, "import 'node:child_process'")).includes('no-restricted-imports'))
    assert.ok((await rules(file, "void import('child_process')")).includes('no-restricted-syntax'))
  }
  assert.deepEqual(
    await rules('packages/agent-runtime/src/launcher.ts', "import 'node:child_process'"),
    [],
  )
})

test('002B 模拟通道不得导入 SDK、网关或进程', async () => {
  const file = 'packages/agent-runtime/src/mock.ts'
  for (const source of ['@anthropic-ai/claude-agent-sdk', './gateway', 'node:child_process']) {
    assert.ok((await rules(file, "import '" + source + "'")).includes('no-restricted-imports'))
  }
  assert.deepEqual(await rules(file, "import '@research/planning'"), [])
})
