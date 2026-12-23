import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'

if (!['x64', 'arm64'].includes(process.arch) || process.platform !== 'linux') {
  console.error('SDK probe needs Linux x64 or arm64 and Bubblewrap.')
  process.exit(1)
}
const runtime = join(import.meta.dirname, '../../../packages/agent-runtime/node_modules')
const sdk = realpathSync(join(runtime, '@anthropic-ai/claude-agent-sdk'))
const cli = realpathSync(join(sdk, '../claude-agent-sdk-linux-' + process.arch + '/claude'))
const bind = (src, dst) => ['--ro-bind', src, dst]
const args = [
  '--unshare-all',
  '--die-with-parent',
  '--new-session',
  '--clearenv',
  ...bind('/usr/lib', '/usr/lib'),
  ...(process.arch === 'x64' ? bind('/usr/lib64', '/usr/lib64') : []),
  '--symlink',
  'usr/lib',
  'lib',
  ...(process.arch === 'x64' ? ['--symlink', 'usr/lib64', 'lib64'] : []),
  '--proc',
  '/proc',
  '--dev',
  '/dev',
  '--tmpfs',
  '/tmp',
  '--dir',
  '/tmp/home',
  '--dir',
  '/tmp/work',
  ...bind(process.execPath, '/bin/node'),
  ...bind(cli, '/bin/claude'),
  ...bind(sdk, '/sdk'),
  ...bind(realpathSync(join(runtime, 'zod')), '/node_modules/zod'),
  ...bind(join(import.meta.dirname, 'probe.mjs'), '/probe.mjs'),
  ...bind(join(runtime, '../src/claude.ts'), '/claude.ts'),
  ...bind(
    join(
      import.meta.dirname,
      '../../../specs/002-research-planning/contracts/plan-content.schema.json',
    ),
    '/schema.json',
  ),
  '--chdir',
  '/tmp/work',
  '--setenv',
  'PATH',
  '/bin',
  '--setenv',
  'HOME',
  '/tmp/home',
  '--setenv',
  'PROBE_ISOLATED',
  '1',
  '/bin/node',
  '/probe.mjs',
]
const result = spawnSync('bwrap', args, {
  stdio: 'inherit',
  timeout: 110000,
  env: { PATH: '/usr/bin:/bin' },
})
if (result.error) console.error(result.error.message)
if (result.status !== 0) {
  console.error('SDK probe unavailable or failed. Generation remains disabled.')
  process.exitCode = 1
}
