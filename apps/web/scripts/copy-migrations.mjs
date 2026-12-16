import { cpSync } from 'node:fs'

cpSync('../../packages/database/drizzle', '.output/server/drizzle', { recursive: true })
