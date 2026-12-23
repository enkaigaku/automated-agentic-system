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

test('V-AC-02 budget reference matches SPEC-001 at 5e08839', () => {
  const reference = read('tests/differential/spec001-budget.ts').replaceAll('\r\n', '\n')
  assert.equal(
    createHash('sha256').update(reference).digest('hex'),
    '1a57e06d5ceec15f5552b35103bf57def38720c4a89724160260dddea32f66d1',
  )
})

test('O-AC-08 CI and local verification include documentation checks', () => {
  const { scripts } = JSON.parse(read('package.json'))
  const ci = parse(read('.github/workflows/ci.yml'))
  assert.ok(ci.jobs.verify.steps.some((step) => step.run === 'pnpm verify'))
  assert.ok(scripts.verify.split(' && ').includes('pnpm verify:quick'))
  assert.ok(scripts['verify:quick'].split(' && ').includes('pnpm docs:check'))
  assert.equal(scripts['docs:check'], 'node verification/docs.mjs')
})

test('O-AC-09 checks public guidance and its implementation together', () => {
  for (const file of [
    'README.md',
    'CONTRIBUTING.md',
    'docs/onboarding/faq.md',
    'apps/web/src/server/planning.server.ts',
    'package.json',
    'packages/new/package.json',
  ]) {
    assert.ok(
      selectRules([file]).some((rule) => rule.id === 'REL-006'),
      file,
    )
  }
})

test('V-AC-03 select trusted checks once for both sides of renames and deleted files', () => {
  assert.deepEqual(selectRules(['LICENSE']), [])
  assert.deepEqual(
    selectRules([
      'packages/projects/old.ts',
      'packages/planning/new.ts',
      'packages/database/dropped.ts',
      'REVIEW.md',
      'verification/reliability.json',
    ]).map((r) => r.id),
    ['REL-001', 'REL-002', 'REL-003', 'REL-004', 'REL-005', 'REL-006'],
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

test('V-AC-03 keep Claude out of CI and require a successful, linked same-repo PR', () => {
  const ci = parse(read('.github/workflows/ci.yml'))
  assert.deepEqual(Object.keys(ci.jobs), ['verify', 'host-tools', 'linux-dev'])
  assert.deepEqual(ci.jobs['host-tools'].strategy.matrix.os, ['macos-latest', 'windows-latest'])
  assert.deepEqual(ci.jobs['linux-dev'].strategy.matrix.os, ['ubuntu-24.04', 'ubuntu-24.04-arm'])
  for (const job of Object.values(ci.jobs)) {
    assert.equal(job.permissions, undefined)
    assert.equal(job['continue-on-error'], undefined)
    assert.doesNotMatch(JSON.stringify(job), /secrets(?:\.|\[)|claude-code-action/)
    const checkout = job.steps.find((step) => step.uses?.startsWith('actions/checkout@'))
    assert.equal(checkout.with['persist-credentials'], false)
  }
  assert.deepEqual(ci.permissions, { contents: 'read' })
  assert.doesNotMatch(JSON.stringify(ci), /CLAUDE_CODE_OAUTH_TOKEN|bootstrap-review/)
  const guard = workflow.jobs.review.if
  assert.ok(guard.includes("github.event.workflow_run.conclusion == 'success'"))
  assert.ok(
    guard.includes('github.event.workflow_run.head_repository.full_name == github.repository'),
  )
  assert.ok(guard.includes('github.event.workflow_run.pull_requests[0].number > 0'))
  assert.ok(guard.includes("github.event.workflow_run.pull_requests[0].base.ref == 'main'"))
  const prepare = workflow.jobs.review.steps.find((step) =>
    step.run?.includes('node verification/context.mjs'),
  )
  assert.match(prepare.run, /node verification\/context\.mjs\s+test -s review-context\.json/)
})

test('V-AC-04 ignore forks, stale heads, bots, closed and draft PRs', () => {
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

test('V-AC-04 use latest bot review per previous head and bound history', () => {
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

test('V-AC-04 exercise exact publishing script offline with mock GitHub responses', (t) => {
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

test('V-AC-05 export only neutral IDs and scenarios to an isolated reviewer', () => {
  const result = spawnSync(process.execPath, ['verification/evaluate.mjs'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  const samples = JSON.parse(result.stdout)
  assert.equal(samples.length, 4)
  for (const item of samples) {
    assert.deepEqual(Object.keys(item).sort(), ['id', 'sample'])
    assert.match(item.id, /^case-\d+$/)
    assert.doesNotMatch(item.sample, /P[012]|none|PR #|误报/)
    assert.ok(!read('verification/reliability.json').includes(item.id))
  }
})

test('V-AC-05 detect missed bugs, false alarms and severity mismatches', () => {
  const labels = {
    'case-4': 'none',
    'case-1': 'P1',
    'case-2': 'P2',
    'case-3': 'none',
  }
  assert.deepEqual(evaluate(labels), {
    recall: 0.5,
    precision: 0.5,
    falsePositiveRate: 0.5,
    severityAccuracy: 0.25,
  })
  assert.throws(() => evaluate({}))
  assert.throws(() => evaluate({ ...labels, 'case-3': 'high' }))
  assert.equal(evaluate({ ...labels, 'case-1': 'none', 'case-2': 'none' }).precision, null)
})
