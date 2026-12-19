import { readFileSync } from 'node:fs'

const cases = JSON.parse(readFileSync(new URL('./evals.json', import.meta.url), 'utf8'))

export function evaluate(labels) {
  let hits = 0,
    bugs = 0,
    falseAlarms = 0,
    exact = 0
  if (!labels || Array.isArray(labels) || Object.keys(labels).length !== cases.length)
    throw new Error('Expected one label per case')
  for (const { id, expected } of cases) {
    const label = labels[id]
    if (!['P0', 'P1', 'P2', 'none'].includes(label))
      throw new Error('Missing or invalid label for ' + id)
    if (expected !== 'none') {
      bugs++
      if (label !== 'none') hits++
    } else if (label !== 'none') falseAlarms++
    if (label === expected) exact++
  }
  return {
    recall: hits / bugs,
    precision: hits + falseAlarms ? hits / (hits + falseAlarms) : null,
    falsePositiveRate: falseAlarms / (cases.length - bugs),
    severityAccuracy: exact / cases.length,
  }
}

if (import.meta.main) {
  const path = process.argv[2]
  const output = path
    ? evaluate(JSON.parse(readFileSync(path, 'utf8')))
    : cases.map(({ id, sample }) => ({ id, sample }))
  console.log(JSON.stringify(output, null, 2))
}
