import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import '../e2e/offline.mjs'

// Resolve the workspace's extensionless TS imports in this standalone Node process.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && context.parentURL?.endsWith('.ts')) {
      for (const suffix of ['.ts', '/index.ts']) {
        const file = new URL(specifier + suffix, context.parentURL)
        if (existsSync(file)) return next(file.href, context)
      }
    }
    return next(specifier, context)
  },
})

const { createPlanningWorker } = await import('../../apps/web/src/server/planning-worker.server.ts')
const { openDatabase } = await import('../../packages/database/src/index.ts')
const { SyntheticProvider } = await import('./provider.ts')
const provider = new SyntheticProvider()
provider.generate = () => process.exit(73)
await createPlanningWorker(openDatabase(process.argv[2]), provider, () =>
  Date.UTC(2026, 11, 1),
).recover()
