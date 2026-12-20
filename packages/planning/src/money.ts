import { z } from 'zod'
import { budgetSchema, profileSchema, usageSchema, type Budget, type Profile } from './contracts'

type Fraction = readonly [bigint, bigint]

function decimal(s: string): Fraction {
  if (s.length > 64 || !/^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(s)) throw Error('无效金额')
  const [integer, fraction = ''] = s.split('.')
  return [BigInt(integer + fraction), 10n ** BigInt(fraction.length)]
}
function jpy([n, d]: Fraction, fx: string) {
  const [a, b] = decimal(fx)
  if (a === 0n) throw Error('汇率必须大于零')
  return z
    .int()
    .nonnegative()
    .parse(Number((n * a + d * b - 1n) / (d * b)))
}

export function invoiceCost(amount: string, fx: string) {
  return jpy(decimal(amount), fx)
}

const priceSchema = profileSchema.pick({ rates: true, fxJpyPerUnit: true })

export function cost(
  pricing: Pick<Profile, 'rates' | 'fxJpyPerUnit'>,
  actual?: z.infer<typeof usageSchema>,
) {
  const { rates, fxJpyPerUnit } = priceSchema.parse({
    rates: pricing.rates,
    fxJpyPerUnit: pricing.fxJpyPerUnit,
  })
  const units = new Map(
    (actual
      ? usageSchema.parse(actual)
      : rates.map((r) => ({ category: r.category, units: r.quotedUnits }))
    ).map((u) => [u.category, u.units]),
  )
  if (units.size !== rates.length || (actual && actual.length !== units.size))
    throw Error('用量类别不匹配')
  let n = 0n,
    d = 1n
  for (const r of rates) {
    const count = units.get(r.category)
    if (count === undefined) throw Error('用量类别不匹配')
    units.delete(r.category)
    const [price, den] = decimal(r.unitPrice)
    const scale = den * BigInt(r.unitSize)
    n = n * scale + price * BigInt(count) * d
    d *= scale
  }
  return jpy([n, d], fxJpyPerUnit)
}

export function budget(
  limitJpy: number | null,
  rows: { heldJpy: number; settledJpy: number | null }[],
  blockedBy: Budget['blockedBy'] = [],
): Budget {
  const settledJpy = rows.reduce((n, r) => n + (r.settledJpy ?? 0), 0)
  const reservedJpy = rows.reduce((n, r) => n + r.heldJpy, 0)
  const balance = limitJpy === null ? null : limitJpy - z.int().parse(settledJpy + reservedJpy)
  return budgetSchema.parse({
    limitJpy,
    settledJpy,
    reservedJpy,
    availableJpy: balance === null ? null : Math.max(0, balance),
    shortfallJpy: balance !== null && balance < 0 ? -balance : 0,
    blockedBy: balance !== null && balance <= 0 ? [...blockedBy, 'INSUFFICIENT'] : blockedBy,
  })
}

export function stopReason(limit: number, estimate: number) {
  return estimate >= limit ? 'SOFT_LIMIT' : null
}
