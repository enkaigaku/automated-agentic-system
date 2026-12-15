import '@tanstack/react-start/server-only'
import { dirname, join } from 'node:path'
import { openDatabase } from '@research/database'

const migrations = import.meta.env.PROD ? join(dirname(process.argv[1]), 'drizzle') : undefined
export const database = openDatabase(undefined, migrations)
