import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  mkdirSync,
  statSync,
  existsSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { developmentEnvironment } from '../scripts/development.mjs'

function sandbox(t) {
  const home = mkdtempSync(join(tmpdir(), 'research-platform-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const run = (args, input) =>
    spawnSync(process.execPath, args, {
      encoding: 'utf8',
      input,
      env: { ...process.env, HOME: home, USERPROFILE: home, RESEARCH_OS_CONTAINER: '' },
    })
  return { home, run }
}

test('AC-02 开发模式清除凭证和正式路径，拒绝 live 持久化', () => {
  const env = developmentEnvironment(
    { ANTHROPIC_API_KEY: 'x', RESEARCH_OS_PLANNER_CONFIG: 'x', CLAUDE_CODE_OAUTH_TOKEN: 'x' },
    'offline',
  )
  assert.deepEqual(env, { VITE_RESEARCH_OS_MODE: 'offline' })
  assert.throws(() => developmentEnvironment({}, 'live'))
})
test('AC-02 向导交互、切换与非法选择', (t) => {
  const { home, run } = sandbox(t)
  const mode = () => readFileSync(join(home, '.research-os-dev/mode'), 'utf8')
  const cli = ['scripts/cli.mjs', 'setup']
  assert.equal(run(cli, '\n').status, 0)
  assert.equal(mode(), 'offline')
  assert.equal(run([...cli, 'mock']).status, 0)
  assert.equal(mode(), 'mock')
  assert.notEqual(run([...cli, 'invalid']).status, 0)
  assert.equal(mode(), 'mock')
})
test('AC-04 私有导入不覆盖、不回显、不默认准入', { skip: process.platform !== 'linux' }, (t) => {
  const { home, run } = sandbox(t)
  const dir = join(home, '.config/research-os')
  const key = join(dir, 'anthropic.key')
  const fake = 'synthetic-key-002b'
  const importKey = (input) => {
    const result = run(['scripts/provision.mjs'], input)
    assert.ok(!(result.stdout + result.stderr).includes(fake))
    return result.status
  }
  assert.notEqual(importKey(fake + '\nsecond'), 0)
  assert.ok(!existsSync(key))
  assert.equal(importKey(fake + '\r\n'), 0)
  assert.notEqual(importKey('replacement'), 0)
  assert.equal(readFileSync(key, 'utf8').trim(), fake)
  const planner = join(dir, 'planner.json')
  for (const file of [key, planner]) assert.equal(statSync(file).mode & 0o777, 0o600)
  const config = JSON.parse(readFileSync(planner))
  assert.equal(config.approval, 'isolated-evaluation')
  assert.equal(config.keyFile, key)
  assert.ok(!JSON.stringify(config).includes(fake))
})
test('AC-04 拒绝符号链接和公开目录', { skip: process.platform !== 'linux' }, (t) => {
  const { home, run } = sandbox(t)
  const target = join(home, '.config/research-os')
  mkdirSync(join(home, 'other'))
  mkdirSync(join(home, '.config'))
  symlinkSync(join(home, 'other'), target)
  const attempt = () => run(['scripts/provision.mjs'], 'synthetic-key').status
  assert.notEqual(attempt(), 0)
  assert.ok(!existsSync(join(home, 'other/anthropic.key')))
  rmSync(target)
  mkdirSync(target)
  chmodSync(target, 0o755)
  assert.notEqual(attempt(), 0)
})

test('AC-05 开发容器拒绝 Live 与密钥导入', (t) => {
  const { home } = sandbox(t)
  for (const mode of ['prepare', 'live']) {
    const result = spawnSync(process.execPath, ['scripts/cli.mjs', 'setup', mode], {
      env: { ...process.env, HOME: home, USERPROFILE: home, RESEARCH_OS_CONTAINER: '1' },
      input: 'synthetic-key',
    })
    assert.notEqual(result.status, 0)
  }
  assert.ok(!existsSync(join(home, '.config/research-os')))
})

test('AC-L1 Live 只向宿主传递选中的网络设置', async () => {
  const { liveEnvironment } = await import('../scripts/development.mjs')
  const env = liveEnvironment({
    https_proxy: 'http://localhost:3128',
    NODE_EXTRA_CA_CERTS: '/ca',
    ANTHROPIC_API_KEY: 'secret',
    NODE_OPTIONS: 'unsafe',
    NODE_TLS_REJECT_UNAUTHORIZED: '0',
    NO_PROXY: '*',
  })
  assert.equal(env.HTTPS_PROXY, 'http://localhost:3128')
  assert.equal(env.NODE_EXTRA_CA_CERTS, '/ca')
  assert.equal(env.NODE_USE_ENV_PROXY, '1')
  for (const k of ['ANTHROPIC_API_KEY', 'NODE_OPTIONS', 'NO_PROXY', 'NODE_TLS_REJECT_UNAUTHORIZED'])
    assert.equal(env[k], undefined)
  assert.equal(liveEnvironment({}).HTTPS_PROXY, undefined)
})
