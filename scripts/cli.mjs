import { dev, setup } from './development.mjs'

try {
  if (process.argv[2] === 'dev') dev()
  else await setup(process.argv[3])
} catch (error) {
  console.error(error.code ? '无法读写本机配置，请检查权限。' : error.message)
  process.exitCode = 1
}
