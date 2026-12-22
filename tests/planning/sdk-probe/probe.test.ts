import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { localProvider } from '../../../packages/agent-runtime/src'

it('T013 单独网络命名空间可用时运行 SDK，隔离不可用时禁止降级', () => {
  const result = spawnSync(process.execPath, [join(import.meta.dirname, 'run.mjs')], {
    env: { PATH: '/usr/bin:/bin' },
    encoding: 'utf8',
    timeout: 115000,
  })
  if (result.status !== 0) {
    expect(result.stdout).toBe('')
    expect(result.stderr).toMatch(/bwrap:|needs Linux x64|spawnSync bwrap ENOENT/)
    expect(localProvider.capabilities().enabled).toBe(false)
    console.warn(
      'T013 未启动 SDK，隔离环境不可用。请在支持 Bubblewrap 的 Linux x64 或 arm64 上单独运行 pnpm sdk:probe。',
    )
    return
  }
  expect(result.stdout.trim().split('\n')).toHaveLength(6)
}, 120000)
