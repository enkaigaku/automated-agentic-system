import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, realpathSync, writeFileSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

function input() {
  if (process.stdin.isTTY) {
    const result = spawnSync(
      '/bin/bash',
      [
        '--noprofile',
        '--norc',
        '-c',
        'IFS= read -rs -p "Anthropic API Key (hidden) > " value && printf "%s" "$value"',
      ],
      { env: {}, encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'], maxBuffer: 1024 },
    )
    console.error('')
    if (result.status !== 0) throw Error()
    return result.stdout
  }
  return piped()
}

async function piped() {
  let value = ''
  process.stdin.setEncoding('utf8')
  for await (const part of process.stdin) {
    value += part
    if (value.length > 514) throw Error()
  }
  return value.replace(/\r?\n$/, '')
}

function privateDirectory() {
  const home = homedir()
  const repo = realpathSync(fileURLToPath(new URL('..', import.meta.url)))
  const parent = join(home, '.config')
  const dir = join(parent, 'research-os')
  if (dir.startsWith(repo + sep)) throw Error()
  for (const path of [home, parent, dir]) {
    if (!existsSync(path)) mkdirSync(path, { mode: 0o700 })
    const info = lstatSync(path)
    if (
      !info.isDirectory() ||
      realpathSync(path) !== path ||
      info.uid !== process.getuid() ||
      info.mode & (path === dir ? 0o077 : 0o022)
    )
      throw Error()
  }
  return dir
}

// Historical T012 example only. Both dates must be replaced after a fresh price review.
function template(keyFile) {
  return {
    approval: 'isolated-evaluation',
    arch: process.arch,
    sdk: '0.3.352',
    keyFile,
    profile: {
      mode: 'api_usage',
      model: 'claude-sonnet-5-5',
      configVersion: '1',
      currency: 'USD',
      rates: ['input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h'].map(
        (category, i) => ({
          category,
          unitSize: 1000000,
          unitPrice: ['2', '10', '0.10', '2.50', '4'][i],
          quotedUnits: [32000, 60000, 0, 0, 0][i],
        }),
      ),
      rateSource: 'T012 历史示例，请重新核对标准单价',
      fxSource: '请核对记账汇率',
      fxAsOf: 'REPLACE_WITH_UTC',
      validUntil: 'REPLACE_WITH_UTC',
      fxJpyPerUnit: '150',
      jpyPerUsd: '150',
    },
  }
}

try {
  if (
    process.platform !== 'linux' ||
    process.env.RESEARCH_OS_CONTAINER ||
    process.argv.length !== 2
  )
    throw Error()
  const dir = privateDirectory()
  const keyFile = join(dir, 'anthropic.key')
  const planner = join(dir, 'planner.json')
  if (existsSync(keyFile) || existsSync(planner)) throw Error()
  console.error('将在 Linux 私有目录写入独立密钥副本与待验收配置。')
  const key = await input()
  if (!/^[!-~]{8,512}$/.test(key)) throw Error()
  const opts = { mode: 0o600, flag: 'wx' }
  writeFileSync(planner, JSON.stringify(template(keyFile), null, 2) + '\n', opts)
  try {
    writeFileSync(keyFile, key + '\n', opts)
  } catch {
    unlinkSync(planner)
    throw Error()
  }
  console.log('导入完成。请核对单价、汇率和有效期，按本机准入流程验收。')
} catch {
  console.error('未完成导入。请检查 Linux 环境、输入、目录权限和已有文件。')
  process.exitCode = 1
}
