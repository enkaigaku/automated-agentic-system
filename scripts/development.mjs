import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'

const base = join(homedir(), '.research-os-dev')
const selection = join(base, 'mode')

function checkMode(mode) {
  if (mode === 'offline' || mode === 'mock') return mode
  throw Error('选择无效，请运行 pnpm run setup')
}

export function developmentEnvironment(source, mode) {
  const env = { ...source, VITE_RESEARCH_OS_MODE: checkMode(mode) }
  delete env.RESEARCH_OS_PLANNER_CONFIG
  delete env.ANTHROPIC_API_KEY
  delete env.CLAUDE_CODE_OAUTH_TOKEN
  return env
}

function run(args, env) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', env })
  process.exitCode = result.status ?? 1
}

export async function setup(choice) {
  if (!choice) {
    const terminal = createInterface({ input: process.stdin, output: process.stdout })
    try {
      choice =
        (
          await terminal.question(
            '模式 [offline] / mock（模拟） / prepare（导入 Linux 私有文件） / live（本次启动正式服务） > ',
          )
        )
          .trim()
          .toLowerCase() || 'offline'
    } finally {
      terminal.close()
    }
  }
  if (choice === 'prepare') {
    run(['scripts/provision.mjs'], process.env)
    return
  }
  if (choice === 'live') {
    if (
      process.platform !== 'linux' ||
      process.env.RESEARCH_OS_CONTAINER ||
      !['x64', 'arm64'].includes(process.arch)
    )
      throw Error('Live 需要独立的 Linux x64 或 arm64 环境和 Bubblewrap')
    const config = join(homedir(), '.config', 'research-os', 'planner.json')
    if (!existsSync(config) || !existsSync('apps/web/.output/server/planner/runner.mjs'))
      throw Error('请先完成 pnpm build 和本机准入配置，见 docs/onboarding/platforms.md')
    console.log('Live 使用生产入口，规划页将显示准入检查结果。开发模式选择不变。')
    run(['apps/web/.output/server/index.mjs'], {
      HOME: homedir(),
      PATH: '/usr/bin:/bin',
      NITRO_HOST: '127.0.0.1',
      NITRO_PORT: '3000',
      RESEARCH_OS_DATA_DIR: process.env.RESEARCH_OS_DATA_DIR,
      RESEARCH_OS_PLANNER_CONFIG: config,
    })
    return
  }
  const mode = checkMode(choice)
  mkdirSync(base, { recursive: true, mode: 0o700 })
  const temp = join(base, randomUUID())
  writeFileSync(temp, mode, { flag: 'wx', mode: 0o600 })
  renameSync(temp, selection)
  console.log('已选择 ' + mode + '。请重启 pnpm dev，模拟项目保存在独立库。')
}

export function dev() {
  const mode = existsSync(selection) ? checkMode(readFileSync(selection, 'utf8')) : 'offline'
  const env = developmentEnvironment(process.env, mode)
  console.log('ResearchOS · ' + mode)
  run([process.env.npm_execpath, '--filter', '@research/web', 'dev'], env)
}
