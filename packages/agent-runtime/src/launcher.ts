import { spawn, spawnSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { z } from 'zod'
import type { IsolatedChannel } from './index'
import { loadConfig } from './config'
import { createGateway, anthropic, type Transport } from './gateway'

const env = { PATH: '/usr/bin:/bin' }
const executable = '/usr/bin/bwrap'
function sandbox(bundle?: string) {
  const staged = bundle ?? join(dirname(process.argv[1] ?? ''), 'planner')
  const src = import.meta.dirname
  const modules = join(src, '../node_modules')
  const built = !!bundle || existsSync(join(staged, 'runner.mjs'))
  const sdk = realpathSync(
    built ? join(staged, 'sdk') : join(modules, '@anthropic-ai/claude-agent-sdk'),
  )
  const cli = built
    ? join(staged, 'claude')
    : join(sdk, '../claude-agent-sdk-linux-' + process.arch + '/claude')
  const bind = (path: string, dest: string) => ['--ro-bind', realpathSync(path), dest]
  return [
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
    ...bind(built ? join(staged, 'zod') : join(modules, 'zod'), '/node_modules/zod'),
    ...bind(join(built ? staged : src, 'runner.mjs'), '/runner.mjs'),
    ...bind(join(built ? staged : src, 'claude.ts'), '/claude.ts'),
    '--chdir',
    '/tmp/work',
    '--setenv',
    'PATH',
    '/bin',
    '--setenv',
    'HOME',
    '/tmp/home',
    '/bin/node',
    '/runner.mjs',
  ]
}

const frame = z.strictObject({ kind: z.enum(['event', 'request']), value: z.unknown() })

export function isolatedChannel(
  path?: string,
  synthetic?: Transport,
  bundle?: string,
): IsolatedChannel {
  let args: string[] = []
  const settings = loadConfig(
    path,
    () => {
      if (process.platform !== 'linux' || !['x64', 'arm64'].includes(process.arch)) return false
      args = sandbox(bundle)
      return (
        spawnSync(executable, [...args, 'check'], { env, stdio: 'ignore', timeout: 8000 })
          .status === 0
      )
    },
    !!synthetic,
  )
  return {
    id: 'anthropic-api-v1',
    capabilities: settings.capabilities,
    // The service reconstructs terminal usage from the local journal only.
    inspect() {
      return {
        [Symbol.asyncIterator]() {
          return { next: () => Promise.resolve({ done: true as const, value: undefined }) }
        },
      }
    },
    prepare({ quote, forward, signal, complete }) {
      if (!complete || !settings.capabilities().enabled || signal.aborted)
        throw Error('未取得转发许可')
      const child = spawn(executable, args, { env, stdio: ['pipe', 'pipe', 'ignore'] })
      child.on('error', () => child.stdout.destroy())
      child.stdin.on('error', () => child.kill('SIGKILL'))
      const close = () => {
        if (!child.killed) child.kill('SIGKILL')
      }
      signal.addEventListener('abort', close, { once: true })
      return {
        close,
        async *query({ prompt, options }) {
          const gateway = createGateway(
            quote,
            forward,
            complete,
            settings.reject,
            synthetic ?? anthropic(settings.credential),
            signal,
            prompt,
          )
          const lines = createInterface({ input: child.stdout })
          const write = (value: unknown) => {
            if (!signal.aborted && !child.killed) child.stdin.write(JSON.stringify(value) + '\n')
          }
          try {
            write({
              prompt,
              model: quote.model,
              limit: quote.softLimitJpy,
              rate: quote.jpyPerUsd,
              schema: options.outputFormat.schema,
            })
            for await (const line of lines) {
              if (signal.aborted || line.length > 2 * 1024 * 1024) break
              const message = frame.parse(JSON.parse(line))
              if (message.kind === 'event') yield message.value
              else write(await gateway(message.value))
            }
          } finally {
            lines.close()
            close()
          }
        },
      }
    },
  }
}
