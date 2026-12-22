import '@tanstack/react-start/server-only'
import { configuredProvider } from '@research/agent-runtime'
import { database } from './database.server'
import { createPlanningWorker } from './planning-worker.server'

export const planning = createPlanningWorker(database, configuredProvider())

void planning.recover().catch(() => console.error('规划启动恢复失败，请核对未完成请求。'))
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    void planning.close()
  })
