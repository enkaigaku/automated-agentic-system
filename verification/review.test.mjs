import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { parse } from 'yaml'
import { eligible, history, selectRules } from './context.mjs'
import { evaluate } from './evaluate.mjs'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const workflow = parse(read('.github/workflows/claude-review.yml'))
const sha = 'a'.repeat(40)

test('AC-02 budget reference matches SPEC-001 at 5e08839', () => {
  const reference = read('tests/differential/spec001-budget.ts').replaceAll('\r\n', '\n')
  assert.equal(
    createHash('sha256').update(reference).digest('hex'),
    '1a57e06d5ceec15f5552b35103bf57def38720c4a89724160260dddea32f66d1',
  )
})

test('AC-03 select trusted checks once for both sides of renames and deleted files', () => {
  assert.deepEqual(selectRules(['README.md']), [])
  assert.deepEqual(
    selectRules([
      'packages/projects/old.ts',
      'packages/planning/new.ts',
      'packages/database/dropped.ts',
      'REVIEW.md',
      'verification/reliability.json',
    ]).map((r) => r.id),
    ['REL-001', 'REL-002', 'REL-003', 'REL-004', 'REL-005'],
  )
  assert.equal(read('.agents/skills/verify/SKILL.md'), read('.claude/skills/verify/SKILL.md'))
  assert.deepEqual(Object.keys(workflow.on), ['workflow_run'])
  const { review, publish } = workflow.jobs
  assert.deepEqual(review.permissions, { contents: 'read', 'pull-requests': 'read' })
  assert.equal(
    review.steps.find((step) => step.uses?.startsWith('actions/checkout@')).with.ref,
    '${{ github.sha }}',
  )
  assert.equal(publish.steps.length, 1)
  assert.equal(publish.steps[0].uses, undefined)
  assert.doesNotMatch(JSON.stringify(publish), /CLAUDE_CODE_OAUTH_TOKEN/)
})

test('AC-04 ignore forks, stale heads, bots, closed and draft PRs', () => {
  const repo = { full_name: 'org/app' }
  const pr = {
    state: 'open',
    draft: false,
    user: { type: 'User' },
    head: { repo, sha },
    base: { repo, ref: 'main' },
  }
  const check = (change) => eligible({ ...pr, ...change }, repo.full_name, sha)
  assert.equal(check({}), true)
  for (const change of [
    { draft: true },
    { state: 'closed' },
    { user: { type: 'Bot' } },
    { base: { repo, ref: 'dev' } },
    { head: { repo, sha: 'b'.repeat(40) } },
    { head: { repo: { full_name: 'fork/app' }, sha } },
  ])
    assert.equal(check(change), false)
})

test('AC-04 use latest bot review per previous head and bound history', () => {
  const report = (id, body = 'old', login = 'github-actions[bot]') => ({
    user: { login },
    body: '## Claude 审查 · ' + id.repeat(40) + '\n' + body,
  })
  const comments = [
    report('1'),
    report('2'),
    report('3'),
    report('4'),
    report('2', 'updated'),
    report('a'),
    report('5', 'fake', 'mallory'),
  ]
  assert.deepEqual(
    history(comments, sha).map((r) => [r.sha[0], r.report]),
    [
      ['3', 'old'],
      ['4', 'old'],
      ['2', 'updated'],
    ],
  )
})

test('AC-04 exercise exact publishing script offline with mock GitHub responses', (t) => {
  if (['bash', 'jq'].some((tool) => spawnSync(tool, ['--version']).status !== 0)) {
    if (process.env.GITHUB_ACTIONS) assert.fail('Missing runner tools')
    return t.skip('Requires bash and jq')
  }
  function run(mode, severity, current = sha, report = 'review') {
    const mock = `gh() {
      case "$*" in
        "api repos/local/test/pulls/1 "*) echo "$CURRENT";;
        "pr comment "*) cat;;
        "api --silent "*) echo "$*";;
        *) exit 2;;
      esac
    }`
    return spawnSync(
      'bash',
      ['-eo', 'pipefail', '-c', mock + '\n' + workflow.jobs.publish.steps[0].run],
      {
        env: {
          PATH: process.env.PATH,
          GITHUB_REPOSITORY: 'local/test',
          PR: '1',
          HEAD_SHA: sha,
          CURRENT: current,
          REVIEW_MODE: mode,
          RESULT: JSON.stringify({ severity, report }),
        },
        encoding: 'utf8',
      },
    )
  }
  for (const mode of ['observe', 'enforce'])
    for (const severity of ['none', 'P2', 'P1', 'P0']) {
      const blocked = mode === 'enforce' && ['P0', 'P1'].includes(severity)
      const result = run(mode, severity)
      assert.equal(result.status, blocked ? 1 : 0, result.stderr)
      assert.ok(result.stdout.includes('## Claude 审查 · ' + sha))
      assert.ok(result.stdout.includes('state=' + (blocked ? 'failure' : 'success')))
    }
  assert.equal(run('observe', 'P1', 'b'.repeat(40)).stdout.trim(), 'Superseded or ineligible PR.')
  for (const invalid of [run('observe', 'bad'), run('observe', 'none', sha, ' ')]) {
    assert.notEqual(invalid.status, 0)
    assert.equal(invalid.stdout, '')
  }
})

test('AC-05 detect missed bugs, false alarms and severity mismatches', () => {
  const labels = {
    'migration-cwd': 'none',
    'recovered-edit': 'P1',
    'leading-zero': 'P2',
    replay: 'none',
  }
  assert.deepEqual(evaluate(labels), {
    recall: 0.5,
    precision: 0.5,
    falsePositiveRate: 0.5,
    severityAccuracy: 0.25,
  })
  assert.throws(() => evaluate({}))
  assert.throws(() => evaluate({ ...labels, replay: 'high' }))
  assert.equal(
    evaluate({ ...labels, 'recovered-edit': 'none', 'leading-zero': 'none' }).precision,
    null,
  )
})
