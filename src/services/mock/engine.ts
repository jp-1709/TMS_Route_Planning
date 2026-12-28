import type { Layout, PlanContext, Truck } from '@/domain/planning'
import { generatePlan } from '@/domain/planning-engine'
import { wrap } from 'comlink'
import type { PlanningService } from '@/workers/planning.worker'

/** Runs the planning engine in its own worker. Where there are no workers (unit tests) it runs in place. */
export async function runEngine(ctx: PlanContext, trucks: Truck[], signal?: AbortSignal): Promise<Layout> {
  if (typeof Worker === 'undefined') return generatePlan(ctx, trucks)
  const worker = new Worker(new URL('../../workers/planning.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<Layout>((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message || 'The planning engine could not start.'))
      signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
      wrap<PlanningService>(worker).generate(ctx, trucks).then(resolve, reject)
    })
  } finally {
    worker.terminate()
  }
}
