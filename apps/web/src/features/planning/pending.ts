import { z } from 'zod'
import {
  acceptanceSchema,
  basisSchema,
  editSchema,
  planBasisSchema,
  quoteSchema,
} from '@research/planning'

const base = z.strictObject({ id: z.uuid(), key: z.uuid() })
const command = z
  .discriminatedUnion('op', [
    base.extend({ op: z.literal('quote'), body: basisSchema }),
    base.extend({ op: z.literal('authorize'), quote: quoteSchema, body: acceptanceSchema }),
    base.extend({ op: z.literal('decline'), target: z.uuid() }),
    base.extend({ op: z.literal('save'), body: editSchema }),
    base.extend({ op: z.literal('confirm'), body: planBasisSchema }),
    base.extend({ op: z.literal('reconcile'), target: z.uuid() }),
    base.extend({ op: z.literal('revoke'), target: z.uuid() }),
  ])
  .refine((c) => c.op !== 'authorize' || c.quote.projectId === c.id)

export type Command = z.infer<typeof command>

const storageKey = (id: string) => 'research:planning:' + id

export function recover(id: string) {
  try {
    const saved = sessionStorage.getItem(storageKey(id))
    if (!saved) return null
    const parsed = command.parse(JSON.parse(saved))
    return parsed.id === id ? parsed : null
  } catch {
    return null
  }
}

export function persist(cmd: Command) {
  try {
    sessionStorage.setItem(storageKey(cmd.id), JSON.stringify(command.parse(cmd)))
    return true
  } catch {
    return false
  }
}

export function clear(cmd: Command) {
  try {
    if (recover(cmd.id)?.key === cmd.key) sessionStorage.removeItem(storageKey(cmd.id))
  } catch {
    /* The page also retains the command in memory. */
  }
}
