import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { checkDocs } from './docs.mjs'

function fixture(t, text) {
  const root = mkdtempSync(join(tmpdir(), 'research-docs-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (name, content) => {
    const path = join(root, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
  write('package.json', JSON.stringify({ scripts: { verify: 'unused' } }))
  write('pnpm-workspace.yaml', 'packages: [modules/*]')
  write('modules/web/package.json', '{}')
  write('docs/architecture/module-map.md', '[Web](../../modules/web/)')
  write('docs/例 子.md', '# **创建** `项目`\n# 创建 项目\n')
  write('README.md', text)
  return { root, write }
}

test('O-AC-08 resolves Markdown references, encoded paths, duplicate headings and root scripts', (t) => {
  const { root } = fixture(
    t,
    [
      '# 入口',
      '[当前](#入口) [指南][link] [外部](https://example.invalid/)',
      '',
      '[link]: docs/例%20子.md#创建-项目-1',
      '',
      '`pnpm verify`',
      '```sh',
      'pnpm install --frozen-lockfile && pnpm run verify',
      '```',
      '```md',
      '[示例](missing.md) pnpm unknown',
      '```',
    ].join('\n'),
  )
  assert.deepEqual(checkDocs(root).errors, [])
})

test('O-AC-08 rejects stale links, scripts and uncovered packages without executing examples', (t) => {
  const { root, write } = fixture(
    t,
    [
      '[旧锚点](#旧) ![图](missing.svg) [越界](../outside.md) [非法](%ZZ)',
      '[缺失引用][broken]',
      '',
      '[broken]: docs/例%20子.md#创建-项目-2',
      '',
      '`pnpm run deleted`',
      '```bash',
      'pnpm verify && pnpm stale',
      '```',
    ].join('\n'),
  )
  write('modules/new/package.json', '{}')
  write('node_modules/unrelated/README.md', '[依赖](ignored.md)')
  const { errors } = checkDocs(root)
  assert.ok(!errors.some((error) => error.includes('ignored.md')))
  for (const target of [
    '#旧',
    'missing.svg',
    '../outside.md',
    '%ZZ',
    '创建-项目-2',
    'deleted',
    'stale',
  ]) {
    assert.ok(
      errors.some((error) => error.includes('README.md') && error.includes(target)),
      target,
    )
  }
  assert.ok(errors.some((error) => error.includes('modules/new')))
})

test('O-AC-08 does not follow links outside the repository', (t) => {
  const { root } = fixture(t, '[逃逸](alias/README.md)')
  const outside = mkdtempSync(join(tmpdir(), 'research-external-'))
  t.after(() => rmSync(outside, { recursive: true, force: true }))
  writeFileSync(join(outside, 'README.md'), 'External document')
  symlinkSync(outside, join(root, 'alias'), 'dir')
  assert.match(checkDocs(root).errors.join('\n'), /alias/)
})
