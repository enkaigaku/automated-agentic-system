import '@tanstack/react-start/server-only'
import { configuredProvider, localProvider, mockProvider } from '@research/agent-runtime'
import { database, mockDevelopment } from './database.server'
import { createPlanningWorker } from './planning-worker.server'

const provider = __RESEARCH_DEV__
  ? mockDevelopment
    ? mockProvider
    : localProvider
  : await configuredProvider()

export const planning = createPlanningWorker(database, provider)

void planning.recover().catch(() => console.error('规划启动恢复失败，请核对未完成请求。'))
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    void planning.close()
  })
