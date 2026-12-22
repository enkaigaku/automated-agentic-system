import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'

export default defineConfig(({ command }) => ({
  define: { __RESEARCH_DEV__: JSON.stringify(command === 'serve') },

  server:
    process.env.RESEARCH_OS_CONTAINER === '1'
      ? { host: '0.0.0.0', port: 3000, strictPort: true }
      : { host: '127.0.0.1' },
  ssr: { external: ['better-sqlite3'] },
  plugins: [
    tanstackStart(),
    nitro({ preset: 'node-server' }),
    react(),
    {
      name: 'check-client-dependencies',
      apply: 'build',
      generateBundle(_, bundle) {
        if (this.environment.name !== 'client') return
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== 'chunk') continue
          for (const id of Object.keys(chunk.modules)) {
            if (
              /better-sqlite3|drizzle-orm|packages\/(?:database|agent-runtime)\/|@anthropic-ai\/|database\.server\./.test(
                id,
              )
            )
              this.error('Server-only dependency in browser bundle: ' + id)
          }
        }
      },
    },
  ],
}))
