import { expose } from 'comlink'
import { generatePlan } from '@/domain/planning-engine'

const service = { generate: generatePlan }
export type PlanningService = typeof service
expose(service)
