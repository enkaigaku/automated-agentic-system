import '@tanstack/react-start/server-only'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '@research/database'

export const mockDevelopment = __RESEARCH_DEV__ && import.meta.env.VITE_RESEARCH_OS_MODE === 'mock'

// Both packages/database/src and Nitro's server/_ssr have a sibling drizzle directory.
export const database = openDatabase(
  mockDevelopment ? join(homedir(), '.research-os-dev', 'mock') : undefined,
)
