import { cpSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

cpSync('../../packages/database/drizzle', '.output/server/drizzle', { recursive: true })

// The SDK and native CLI run out of process, outside Nitro's module graph.
if (process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch)) {
  const runtime = '../../packages/agent-runtime'
  const sdk = realpathSync(join(runtime, 'node_modules/@anthropic-ai/claude-agent-sdk'))
  const dest = '.output/server/planner'
  for (const [file, source] of Object.entries({
    sdk,
    claude: join(sdk, '../claude-agent-sdk-linux-' + process.arch + '/claude'),
    zod: join(runtime, 'node_modules/zod'),
    'runner.mjs': join(runtime, 'src/runner.mjs'),
    'claude.ts': join(runtime, 'src/claude.ts'),
  })) {
    const root = realpathSync(source)
    cpSync(root, join(dest, file), {
      recursive: true,
      // Zod ships its own TypeScript test suite alongside the runtime.
      filter: (path) => file !== 'zod' || path !== join(root, 'src'),
    })
  }
}
