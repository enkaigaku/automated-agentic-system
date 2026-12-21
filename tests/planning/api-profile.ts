import { profile } from './provider'

export const apiProfile = {
  ...profile,
  mode: 'api_usage' as const,
  model: 'test-model-001',
  rates: ['input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h'].map(
    (category, i) => ({
      category,
      unitPrice: i === 1 ? '200' : '100',
      unitSize: 1000000,
      quotedUnits: [4000, 5, 0, 0, 0][i],
    }),
  ),
}

export const units = (input: number, output: number) =>
  apiProfile.rates.map(({ category }, i) => ({ category, units: [input, output, 0, 0, 0][i] }))
