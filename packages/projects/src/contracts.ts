import { z } from 'zod'

export const inputSchema = z.strictObject({
  name: z.string(),
  topic: z.string(),
  objective: z.string(),
  scope: z.string(),
  budgetInput: z.string(),
})

export type ProjectInput = z.infer<typeof inputSchema>

export type FieldErrors = Partial<Record<keyof ProjectInput, string>>

export const version = z.int().positive()

export const id = z.uuid()

export const receiptSchema = z.strictObject({ projectId: id, committedVersion: version })

export const summarySchema = z.strictObject({
  id,
  name: z.string().min(1),
  topic: z.string().min(1),
  version,
  updatedAt: z.iso.datetime(),
  archivedAt: z.iso.datetime().nullable(),
})

export type Summary = z.infer<typeof summarySchema>

const missing = z.enum(['objective', 'scope', 'budgetJpy'])

export type Missing = z.infer<typeof missing>

export const projectSchema = summarySchema.extend({
  createdAt: z.iso.datetime(),
  objective: z.string().min(1).nullable(),
  scope: z.string().min(1).nullable(),
  budgetJpy: z.int().min(1).max(999999999).nullable(),
  missingFields: z.array(missing),
  readyForPlanning: z.boolean(),
  artifactRefs: z.array(z.strictObject({ artifactId: z.string(), label: z.string() })),
})

export type Project = z.infer<typeof projectSchema>

export const changeSchema = z.strictObject({ expectedVersion: version, fields: inputSchema })

export const archiveSchema = z.strictObject({ expectedVersion: version })

export const commandSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), key: id, body: inputSchema }),
  z.strictObject({ action: z.literal('update'), key: id, target: id, body: changeSchema }),
  z.strictObject({ action: z.literal('archive'), key: id, target: id, body: archiveSchema }),
])

export type Command = z.infer<typeof commandSchema>

export type Operation = Command['action'] | 'list' | 'get'

const statusByCode = {
  BAD_REQUEST: 400,
  NOT_FOUND: 404,
  INVALID_FIELDS: 422,
  KEY_REUSED: 409,
  VERSION_CONFLICT: 409,
  ARCHIVED: 409,
  READ_FAILED: 503,
  WRITE_FAILED: 503,
  RESULT_UNKNOWN: 503,
} as const

export type ErrorCode = keyof typeof statusByCode

export class ProjectError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly fields?: FieldErrors,
  ) {
    super(message)
  }
  get status() {
    return statusByCode[this.code]
  }
}

const errorSchema = z.strictObject({
  code: z.custom<ErrorCode>(
    (code) => typeof code === 'string' && Object.hasOwn(statusByCode, code),
  ),
  message: z.string().min(1),
  fields: z.partialRecord(inputSchema.keyof(), z.string().min(1)).optional(),
})

export function decodeError(op: Operation, status: number, response: unknown) {
  const parsed = errorSchema.safeParse(response)
  if (!parsed.success) return
  const { code, message, fields } = parsed.data
  if (statusByCode[code] !== status) return
  if (code === 'INVALID_FIELDS' ? !fields || !Object.keys(fields).length : fields !== undefined)
    return
  const read = op === 'list' || op === 'get'
  if (code === 'NOT_FOUND' && (op === 'create' || op === 'list')) return
  if (code === 'INVALID_FIELDS' && op !== 'create' && op !== 'update') return
  if (status === 409 && (read || (op === 'create' && code !== 'KEY_REUSED'))) return
  if (status === 503 && read !== (code === 'READ_FAILED')) return
  return new ProjectError(code, message, fields)
}
