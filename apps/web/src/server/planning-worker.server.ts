import { planningService, type Database } from '@research/database'
import type { Provider } from '@research/planning'

export function createPlanningWorker(db: Database, provider: Provider, clock = Date.now) {
  const service = planningService(db, provider, clock)
  const shutdown = new AbortController()
  const queues = new Map<string, Promise<void>>()

  function reportFailure() {
    // Never log raw provider errors. The next scan can recover from SQLite.
    console.error('规划调度中断，请核对未完成请求。')
  }

  function schedule(projectId: string, startup: boolean) {
    const previous = queues.get(projectId) ?? Promise.resolve()
    const run = previous.then(async () => {
      if (shutdown.signal.aborted) return
      for (const { requestId, dispatch } of service.pending(startup, projectId)) {
        if (shutdown.signal.aborted) return
        if (dispatch) await service.run(projectId, requestId, shutdown.signal)
        else await service.inspect(projectId, requestId, shutdown.signal)
      }
    })
    const tail = run.catch(reportFailure).finally(() => {
      if (queues.get(projectId) === tail) queues.delete(projectId)
    })
    queues.set(projectId, tail)
    return run
  }
  function write(...args: Parameters<typeof service.write>) {
    const receipt = service.write(...args)
    if (args[2] === 'authorize' || args[2] === 'reconcile') void schedule(args[0], false)
    return receipt
  }
  async function idle() {
    while (queues.size) await Promise.all(queues.values())
  }
  async function recover() {
    if (shutdown.signal.aborted) return
    const projects = new Set(service.pending(true).map((job) => job.projectId))
    await Promise.all([...projects].map((id) => schedule(id, true)))
  }
  return {
    write,
    read: service.read,
    request: service.request,
    recover,
    idle,
    close: () => {
      shutdown.abort()
      return idle()
    },
  }
}
