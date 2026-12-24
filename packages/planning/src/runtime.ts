import { z } from 'zod'
import {
  contentSchema,
  invoiceSchema,
  profileSchema,
  stopCode,
  usageSchema,
  validProfile,
  type Quote,
} from './contracts'

export const configSchema = profileSchema
  .extend({ validUntil: z.iso.datetime() })
  .refine(validProfile)
  .refine((p) =>
    p.currency === 'JPY' ? /^1(\.0+)?$/.test(p.fxJpyPerUnit) : p.fxJpyPerUnit === p.jpyPerUsd,
  )

export type Config = z.infer<typeof configSchema>

export type Capability = { enabled: true; config: Config } | { enabled: false; reason: string }

export type Ticket = {
  providerId: string
  instanceId: string
  requestId: string
  attemptId: string
  quote: Quote
}

const reference = z.string().regex(/^[a-zA-Z0-9._:-]{1,160}$/)
const record = z.strictObject({ callId: reference, recordId: reference })

export const proofSchema = z.strictObject({
  final: z.literal(true),
  records: z
    .array(
      z.discriminatedUnion('kind', [
        record.extend({ kind: z.literal('usage'), usage: usageSchema }),
        record.extend({ kind: z.literal('invoice'), invoice: invoiceSchema }),
      ]),
    )
    .min(1),
  replaces: z.strictObject({ acceptedEventId: z.uuid(), conflictEventId: z.uuid() }).optional(),
})

export type Proof = z.infer<typeof proofSchema>

export const signalSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('result'), content: contentSchema }),
  z.strictObject({ kind: z.literal('progress'), estimateJpy: z.int().nonnegative() }),
  z.strictObject({ kind: z.literal('stop'), reason: stopCode }),
  z.strictObject({ kind: z.literal('usage'), usage: usageSchema }),
  z.strictObject({ kind: z.literal('invoice'), invoice: invoiceSchema }),
  z.strictObject({
    kind: z.literal('failed'),
    reason: z.enum(['INVALID_OUTPUT', 'DENIED', 'NO_RESULT', 'NOT_SENT', 'INTERRUPTED']),
  }),
  z.strictObject({ kind: z.literal('unknown') }),
])

export type PlanningSignal = z.infer<typeof signalSchema>

export const envelopeSchema = z.strictObject({
  schemaVersion: z.literal(1),
  providerId: reference,
  instanceId: z.uuid(),
  projectId: z.uuid(),
  occurredAt: z.iso.datetime(),
  proof: proofSchema.optional(),
  eventId: z.uuid(),
  requestId: z.uuid(),
  attemptId: z.uuid(),
  signal: signalSchema,
})

export type Envelope = z.infer<typeof envelopeSchema>

// Only final result records with a valid envelope may be classified as invalid output.
// Never copy the rejected model text into the audit trail.
const resultEnvelope = envelopeSchema.extend({ signal: z.object({ kind: z.literal('result') }) })

export function decodeEvent(raw: unknown): Envelope {
  const event = envelopeSchema.safeParse(raw)
  if (event.success) {
    const { signal, proof } = event.data
    if ((signal.kind === 'usage' || signal.kind === 'invoice') !== Boolean(proof))
      throw Error('计费证据不匹配')
    return event.data
  }
  const record = resultEnvelope.parse(raw)
  return { ...record, signal: { kind: 'failed', reason: 'INVALID_OUTPUT' } }
}

export function identity(t: Ticket) {
  return {
    schemaVersion: 1 as const,
    projectId: t.quote.projectId,
    requestId: t.requestId,
    attemptId: t.attemptId,
    instanceId: t.instanceId,
    providerId: t.providerId,
  }
}

export type DeliveryIssue =
  'CONNECT_REFUSED' | 'DNS_FAILED' | 'NETWORK_UNKNOWN' | 'HTTP_ERROR' | 'INVALID_RESPONSE'

export type DeliveryFailure = { callId: string; issue: DeliveryIssue }

export type BeforeForward = (
  estimateJpy: number | null,
  callId?: string,
  failure?: DeliveryFailure,
) => boolean

export type TransferReceipt = (
  callId: string,
  upstreamId: string,
  usage: z.infer<typeof usageSchema>,
) => void

export interface Provider {
  readonly id: string
  capabilities(): Capability
  generate(
    ticket: Ticket,
    signal: AbortSignal,
    forward: BeforeForward,
    complete?: TransferReceipt,
  ): AsyncIterable<unknown>
  inspect(ticket: Ticket, signal: AbortSignal): AsyncIterable<unknown>
}

export class PlanningError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 409,
    readonly fields?: { path: string; message: string }[],
  ) {
    super(message)
  }
}
