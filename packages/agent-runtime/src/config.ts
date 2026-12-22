import { createHmac } from 'node:crypto'
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  openSync,
  readFileSync,
  realpathSync,
} from 'node:fs'
import { dirname, isAbsolute, join, sep } from 'node:path'
import { z } from 'zod'
import { configSchema, cost, type Capability } from '@research/planning'

import { usdLimit } from './claude'

const settings = z.strictObject({
  approval: z.enum(['isolated-evaluation', 'validated']),
  sdk: z.literal('0.3.352'),
  keyFile: z.string(),
  arch: z.enum(['x64', 'arm64']).optional(),
  profile: configSchema,
})
function privateFile(path: string) {
  let root = process.cwd()
  for (let dir = root; dirname(dir) !== dir; dir = dirname(dir)) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      root = dir
      break
    }
  }
  if (!isAbsolute(path) || realpathSync(path).startsWith(root + sep)) throw Error('配置位置不安全')
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = fstatSync(fd)
    if (
      !info.isFile() ||
      info.uid !== process.getuid?.() ||
      (info.mode & 0o077) !== 0 ||
      info.size > 32768
    )
      throw Error('配置权限无效')
    return readFileSync(fd, 'utf8').trim()
  } finally {
    closeSync(fd)
  }
}

export function loadConfig(path: string | undefined, isolated: () => boolean, evaluation = false) {
  let blocked = '尚无已验证的模型通道。请先在本机服务端配置 API Key 和计价资料。'
  let config: Capability = { enabled: false, reason: blocked }
  let key = ''
  const disable = (reason: string) => {
    key = ''
    config = { enabled: false, reason }
  }
  if (path) {
    try {
      blocked = '请检查规划配置文件的路径、权限、模型、费率与汇率。'
      const setup = settings.parse(JSON.parse(privateFile(path)))
      if (setup.approval === 'isolated-evaluation' && !evaluation) {
        blocked = '本机配置仅限隔离评测，尚未通过真实生成验收。'
        throw Error()
      }
      // Legacy approvals only covered Linux x64. Never import them onto ARM.
      if (setup.approval === 'validated' && (setup.arch ?? 'x64') !== process.arch) {
        blocked = '配置对应其他 CPU 架构，请在本机重新验收。'
        throw Error()
      }
      const p = setup.profile
      if (
        p.mode !== 'api_usage' ||
        !/^[-a-zA-Z0-9.]{1,100}$/.test(p.model) ||
        p.model.endsWith('-latest') ||
        !cost(p)
      )
        throw Error()
      usdLimit(cost(p), p.jpyPerUsd)
      blocked = '报价资料已过期或尚未生效，请更新 API 单价及汇率。'
      if (Date.parse(p.validUntil) <= Date.now() || Date.parse(p.fxAsOf) > Date.now()) throw Error()
      blocked = '请在服务端检查 API 密钥文件及仅限本人读取的权限。'
      key = privateFile(setup.keyFile)
      if (!/^[!-~]{8,512}$/.test(key) || JSON.stringify(p).includes(key)) throw Error()
      blocked = '隔离运行或计量通道未就绪，请检查 Linux、Bubblewrap 及 SDK 部署。'
      if (!isolated()) throw Error()
      // A public revision changes on key rotation without storing any key material.
      const configVersion = createHmac('sha256', key)
        .update(
          JSON.stringify([
            setup.approval,
            setup.sdk,
            p,
            ...(process.arch === 'x64' ? [] : [process.arch]),
          ]),
        )
        .digest('hex')
        .slice(0, 24)
      config = { enabled: true, config: { ...p, configVersion } }
    } catch {
      disable(blocked)
    }
  }
  return {
    capabilities: (): Capability => {
      if (config.enabled && Date.parse(config.config.validUntil) <= Date.now())
        disable('报价资料已过期，请更新 API 单价及汇率。')
      return config
    },
    credential: () => {
      if (!key) throw Error('通道不可用')
      return key
    },
    reject: () => disable('API 认证失败。请核对密钥和权限后重启服务。'),
  }
}
