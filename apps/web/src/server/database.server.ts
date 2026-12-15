import '@tanstack/react-start/server-only'
import { openDatabase } from '@research/database'

// Both packages/database/src and Nitro's server/_ssr have a sibling drizzle directory.
export const database = openDatabase()
