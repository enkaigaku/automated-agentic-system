import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import SQLite from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { planningTransfers as calls } from './schema'
import { reconcileTransfer } from './planning/reconciliation'

function main() {
  const [operation, arg] = process.argv.slice(2)
  if (!arg || !['review', 'apply'].includes(operation)) throw Error()
  const file = join(
    process.env.RESEARCH_OS_DATA_DIR || join(homedir(), '.research-os'),
    'projects.sqlite',
  )
  const connection = new SQLite(file, { fileMustExist: true, readonly: operation === 'review' })
  try {
    const db = drizzle(connection)
    if (operation === 'review') {
      const rows = db
        .select({
          requestId: calls.requestId,
          callId: calls.callId,
          configVersion: calls.configVersion,
          startedAt: calls.startedAt,
          completedAt: calls.completedAt,
        })
        .from(calls)
        .where(eq(calls.requestId, z.uuid().parse(arg)))
        .all()
      if (!rows.length) throw Error()
      console.log(JSON.stringify(rows))
      return
    }
    const stat = statSync(arg)
    if (!stat.isFile() || !stat.size || (stat.mode & 0o077) !== 0) throw Error()
    const raw: unknown = JSON.parse(readFileSync(0, 'utf8'))
    const hash = createHash('sha256').update(readFileSync(arg)).digest('hex')
    z.object({ evidenceSha256: z.literal(hash) }).parse(raw)
    console.log(reconcileTransfer(db, raw))
  } finally {
    connection.close()
  }
}
try {
  main()
} catch {
  console.error(
    '核对未完成。请检查原请求、封存时间、凭据和文件权限，参见 docs/onboarding/platforms.md。',
  )
  process.exitCode = 1
}
